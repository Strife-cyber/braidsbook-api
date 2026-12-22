import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, gt, isNull, type SQL } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { z } from 'zod';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { calls } from '../db/schema/index.js';
import { defineJob } from '../jobs/job.js';
import { JobService } from '../jobs/jobs.service.js';
import { LiveEvents } from '../realtime/live-events.js';
import type { Call, CallAccessDto, CallEndReason } from './call.contracts.js';
import { CallPush, RING_SECONDS } from './call-push.service.js';
import { CallReader } from './call-reader.service.js';
import { CallServer, type CallServerEvent } from './call-server.js';
import { peopleOf } from './participants.js';

export const stopRinging = defineJob('call.stop-ringing', z.object({ callId: z.uuid() }));

const isOpen = isNull(calls.endedAt);
const isUnanswered = isNull(calls.answeredAt);

// The database decides who wins when two things happen at once: every change states what must
// still be true, and only one open call per chat can exist.
@Injectable()
export class CallService implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly jobs: JobService,
    private readonly live: LiveEvents,
    private readonly server: CallServer,
    private readonly reader: CallReader,
    private readonly pushes: CallPush,
  ) {}

  onModuleInit(): void {
    this.jobs.handle(stopRinging, ({ callId }) => this.close(callId, 'no_answer', isUnanswered));
  }

  async start(userId: string, conversationId: string, kind: Call['kind']): Promise<CallAccessDto> {
    const people = await peopleOf(this.db, conversationId);
    if (!people.includes(userId)) throw new AppError('common.not_found');
    await this.requireNoCall(conversationId);

    const id = uuidv7();
    await this.server.open(id);
    const startedAt = this.clock.now();
    const isSaved = await this.db.transaction(async (tx) => {
      const saved = await tx
        .insert(calls)
        .values({ id, conversationId, callerId: userId, kind, startedAt })
        .onConflictDoNothing()
        .returning({ id: calls.id });
      if (saved.length === 0) return false;
      await this.pushes.plan(tx, id, 'incoming_call');
      const end = new Date(startedAt.getTime() + RING_SECONDS * 1000);
      await this.jobs.schedule(tx, stopRinging, { callId: id }, end);
      return true;
    });
    if (!isSaved) {
      await this.server.close(id);
      throw new AppError('call.in_progress');
    }
    const call = await this.reader.one(userId, id);
    const others = people.filter((person) => person !== userId);
    this.live.send(others, 'call:ringing', call);
    return { call, ...(await this.server.access(id, userId, kind)) };
  }

  // The first to answer gets the call; it stops ringing on every other device.
  async answer(userId: string, callId: string): Promise<CallAccessDto> {
    const before = await this.reader.one(userId, callId);
    if (before.caller.id === userId) throw new AppError('auth.forbidden');
    const now = this.clock.now();
    const ringingSince = new Date(now.getTime() - RING_SECONDS * 1000);
    const answered = await this.db
      .update(calls)
      .set({ answeredAt: now })
      .where(and(eq(calls.id, callId), isOpen, isUnanswered, gt(calls.startedAt, ringingSince)))
      .returning({ id: calls.id });
    const call = await this.reader.one(userId, callId);
    if (answered.length === 0) {
      throw new AppError(call.status === 'in_progress' ? 'call.already_answered' : 'call.ended');
    }
    const { conversationId, kind } = call;
    const people = await peopleOf(this.db, conversationId);
    this.live.send(people, 'call:answered', { callId, conversationId, userId });
    return { call, ...(await this.server.access(callId, userId, kind)) };
  }

  // Hanging up, giving up or refusing, whichever applies. Doing it twice is harmless.
  async end(userId: string, callId: string): Promise<void> {
    const { caller, status, conversationId } = await this.reader.one(userId, callId);
    if (status === 'in_progress') return this.close(callId, 'hung_up');
    if (status !== 'ringing') return;
    if (caller.id === userId) return this.close(callId, 'cancelled');
    const people = await peopleOf(this.db, conversationId);
    if (people.length <= 2) return this.close(callId, 'declined', isUnanswered);
    // In a salon chat it keeps ringing for the others.
    this.live.send([userId], 'call:ended', { callId, conversationId, reason: 'declined' });
  }

  // An app that crashed or lost its network never says it hung up; LiveKit does.
  async follow({ event, room, participant }: CallServerEvent): Promise<void> {
    const callId = z.uuid().safeParse(room?.name).data;
    if (!callId) return;
    // The same person came in again from another connection: they are still there.
    const cameBack = participant?.disconnectReason === 'DUPLICATE_IDENTITY';
    if (event === 'room_finished' || (event === 'participant_left' && !cameBack)) {
      await this.close(callId, 'disconnected');
    }
  }

  // An open call blocks the chat, so one whose end was never heard of is closed here.
  private async requireNoCall(conversationId: string): Promise<void> {
    const [open] = await this.db
      .select()
      .from(calls)
      .where(and(eq(calls.conversationId, conversationId), isOpen));
    if (!open) return;
    const age = this.clock.now().getTime() - open.startedAt.getTime();
    if (!open.answeredAt && age >= RING_SECONDS * 1000) {
      return this.close(open.id, 'no_answer', isUnanswered);
    }
    if (await this.server.isOpen(open.id)) throw new AppError('call.in_progress');
    await this.close(open.id, 'disconnected');
  }

  private async close(callId: string, reason: CallEndReason, only?: SQL): Promise<void> {
    const closed = await this.db.transaction(async (tx) => {
      const [call] = await tx
        .update(calls)
        .set({ endedAt: this.clock.now() })
        .where(and(eq(calls.id, callId), isOpen, only))
        .returning();
      if (call && !call.answeredAt && reason !== 'declined') {
        await this.pushes.plan(tx, callId, 'missed_call');
      }
      return call;
    });
    if (!closed) return;
    const { conversationId } = closed;
    const people = await peopleOf(this.db, conversationId);
    this.live.send(people, 'call:ended', { callId, conversationId, reason });
    await this.server.close(callId);
  }
}
