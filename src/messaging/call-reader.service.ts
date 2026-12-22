import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, type SQL, sql } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage, type PaginationQuery } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import { calls, conversationParticipants, files, userProfiles } from '../db/schema/index.js';
import type { Call, CallPageDto } from './call.contracts.js';
import { peopleOf } from './participants.js';

function statusOf(call: { answeredAt: Date | null; endedAt: Date | null }): Call['status'] {
  if (call.endedAt) return call.answeredAt ? 'finished' : 'missed';
  return call.answeredAt ? 'in_progress' : 'ringing';
}

@Injectable()
export class CallReader {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly fileUrls: FileUrls,
  ) {}

  // Newest first.
  async list(userId: string, conversationId: string, page: PaginationQuery): Promise<CallPageDto> {
    const people = await peopleOf(this.db, conversationId);
    if (!people.includes(userId)) throw new AppError('common.not_found');
    const where = eq(calls.conversationId, conversationId);
    const [items, [counted]] = await Promise.all([
      this.read(where, page),
      this.db.select({ total: count() }).from(calls).where(where),
    ]);
    return makePage(items, counted?.total ?? 0, page);
  }

  // A call in a chat of other people answers "not found", like one that does not exist.
  async one(userId: string, callId: string): Promise<Call> {
    const mine = this.db
      .select({ one: sql`1` })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, calls.conversationId),
          eq(conversationParticipants.userId, userId),
        ),
      );
    const where = and(eq(calls.id, callId), sql`EXISTS ${mine}`);
    const [call] = await this.read(where, { offset: 0, limit: 1 });
    if (!call) throw new AppError('common.not_found');
    return call;
  }

  private async read(where: SQL | undefined, page: PaginationQuery): Promise<Call[]> {
    const rows = await this.db
      .select({
        call: calls,
        caller: {
          id: userProfiles.userId,
          firstName: userProfiles.firstName,
          lastName: userProfiles.lastName,
        },
        avatarKey: files.storageKey,
      })
      .from(calls)
      .innerJoin(userProfiles, eq(userProfiles.userId, calls.callerId))
      .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
      .where(where)
      .orderBy(desc(calls.startedAt), desc(calls.id))
      .offset(page.offset)
      .limit(page.limit);
    return rows.map(({ call, caller, avatarKey }) => ({
      id: call.id,
      conversationId: call.conversationId,
      kind: call.kind,
      status: statusOf(call),
      caller: { ...caller, avatarUrl: avatarKey ? this.fileUrls.publicUrl(avatarKey) : null },
      startedAt: call.startedAt.toISOString(),
      answeredAt: call.answeredAt?.toISOString() ?? null,
      endedAt: call.endedAt?.toISOString() ?? null,
    }));
  }
}
