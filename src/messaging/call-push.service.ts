import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { Clock } from '../common/clock/clock.js';
import { FileUrls } from '../common/files/file-urls.js';
import type { Language } from '../common/i18n/language.js';
import { DB, type Db } from '../db/db.module.js';
import { calls, conversationParticipants, files, userProfiles } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { defineJob } from '../jobs/job.js';
import { JobService } from '../jobs/jobs.service.js';
import { DeviceService } from '../notifications/device.service.js';

export const pushCall = defineJob(
  'call.push',
  z.object({ callId: z.uuid(), type: z.enum(['incoming_call', 'missed_call']) }),
);
type PushType = z.infer<typeof pushCall.data>['type'];

export const RING_SECONDS = 45;
const MISSED_TTL_SECONDS = 86_400;
const TEXT: Record<Language, Record<PushType, Record<'audio' | 'video', string>>> = {
  fr: {
    incoming_call: { audio: 'Appel entrant', video: 'Appel vidéo entrant' },
    missed_call: { audio: 'Appel manqué', video: 'Appel vidéo manqué' },
  },
  en: {
    incoming_call: { audio: 'Incoming call', video: 'Incoming video call' },
    missed_call: { audio: 'Missed call', video: 'Missed video call' },
  },
};

// Rings phones where the app is closed. "Missed call" has the same tag, so it takes the place of
// the ringing notification.
@Injectable()
export class CallPush implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly jobs: JobService,
    private readonly devices: DeviceService,
    private readonly fileUrls: FileUrls,
  ) {}

  onModuleInit(): void {
    this.jobs.handle(pushCall, ({ callId, type }) => this.push(callId, type));
  }

  async plan(tx: Tx, callId: string, type: PushType): Promise<void> {
    await this.jobs.schedule(tx, pushCall, { callId, type }, this.clock.now());
  }

  private async push(callId: string, type: PushType): Promise<void> {
    const [found] = await this.db
      .select({ call: calls, name: userProfiles.firstName, avatarKey: files.storageKey })
      .from(calls)
      .innerJoin(userProfiles, eq(userProfiles.userId, calls.callerId))
      .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
      .where(eq(calls.id, callId));
    if (!found) return;
    const { call, name, avatarKey } = found;
    const age = Math.floor((this.clock.now().getTime() - call.startedAt.getTime()) / 1000);
    const ttlSeconds = (type === 'incoming_call' ? RING_SECONDS : MISSED_TTL_SECONDS) - age;
    const isOver = call.endedAt !== null;
    if (call.answeredAt || isOver !== (type === 'missed_call') || ttlSeconds <= 0) return;

    const { conversationId, callerId, kind } = call;
    const people = await this.db
      .select({ id: userProfiles.userId, language: userProfiles.language })
      .from(conversationParticipants)
      .innerJoin(userProfiles, eq(userProfiles.userId, conversationParticipants.userId))
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          ne(conversationParticipants.userId, callerId),
        ),
      );
    const results = await Promise.allSettled(
      people.map(({ id, language }) =>
        this.devices.push(id, {
          title: name || 'Braidsbook',
          body: TEXT[language][type][kind],
          imageUrl: avatarKey && this.fileUrls.publicUrl(avatarKey),
          data: { type, callId, conversationId, kind },
          tag: callId,
          ttlSeconds,
        }),
      ),
    );
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
}
