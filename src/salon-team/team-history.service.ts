import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import { auditLog, files, userProfiles } from '../db/schema/index.js';
import { SalonAccessService } from '../professionals/salon-access.service.js';
import {
  type ListTeamEventsDto,
  MEMBER_ACTIONS,
  memberDetailsSchema,
  type TeamEventPageDto,
} from './team-history.contracts.js';

const PREFIX = 'salon.member_';

// Who joined, left or changed role in a salon, and who decided it.
@Injectable()
export class TeamHistoryService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: SalonAccessService,
    private readonly fileUrls: FileUrls,
  ) {}

  async read(
    ownerId: string,
    salonId: string,
    query: ListTeamEventsDto,
  ): Promise<TeamEventPageDto> {
    await this.access.requireOwner(ownerId, salonId);
    const actions = query.action ? [query.action] : MEMBER_ACTIONS;
    const where = and(
      eq(auditLog.entityType, 'salon'),
      eq(auditLog.entityId, salonId),
      inArray(
        auditLog.action,
        actions.map((action) => PREFIX + action),
      ),
      query.hairdresserId
        ? eq(sql`${auditLog.details}->>'hairdresserId'`, query.hairdresserId)
        : undefined,
    );
    const [rows, [counted]] = await Promise.all([
      this.db
        .select()
        .from(auditLog)
        .where(where)
        .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
        .offset(query.offset)
        .limit(query.limit),
      this.db.select({ total: count() }).from(auditLog).where(where),
    ]);
    const events = rows.map((row) => ({ ...row, details: memberDetailsSchema.parse(row.details) }));
    const people = await this.people(
      events.flatMap(({ actorId, details }) =>
        actorId ? [actorId, details.hairdresserId] : [details.hairdresserId],
      ),
    );
    const personOf = (id: string) =>
      people.get(id) ?? { id, firstName: '', lastName: '', avatarUrl: null };
    const items = events.map(({ id, action, actorId, details, createdAt }) => ({
      id,
      action: action.slice(PREFIX.length) as (typeof MEMBER_ACTIONS)[number],
      hairdresser: personOf(details.hairdresserId),
      actor: actorId ? personOf(actorId) : null,
      oldRole: details.from,
      newRole: details.to,
      reason: details.reason,
      cancelledReservations: details.cancelledReservations,
      createdAt: createdAt.toISOString(),
    }));
    return makePage(items, counted?.total ?? 0, query);
  }

  private async people(ids: string[]) {
    const rows = await this.db
      .select({
        id: userProfiles.userId,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
        avatarKey: files.storageKey,
      })
      .from(userProfiles)
      .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
      .where(inArray(userProfiles.userId, [...new Set(ids)]));
    return new Map(
      rows.map(({ avatarKey, ...person }) => [
        person.id,
        { ...person, avatarUrl: avatarKey && this.fileUrls.publicUrl(avatarKey) },
      ]),
    );
  }
}
