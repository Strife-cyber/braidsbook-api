import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, exists, gt, gte, inArray, lte, type SQL, sql } from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/pg-core';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage, type PaginationQuery } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import {
  files,
  places,
  reservations,
  salonMembers,
  timeOff,
  userProfiles,
} from '../db/schema/index.js';
import { SalonAccessService } from '../professionals/salon-access.service.js';
import type {
  MyTimeOffQueryDto,
  SalonTimeOffQueryDto,
  TimeOffDto,
  TimeOffPageDto,
} from './time-off.contracts.js';

@Injectable()
export class TimeOffReader {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly access: SalonAccessService,
    private readonly fileUrls: FileUrls,
  ) {}

  mine(hairdresserId: string, query: MyTimeOffQueryDto): Promise<TimeOffPageDto> {
    const where = and(
      eq(timeOff.hairdresserId, hairdresserId),
      query.status ? eq(timeOff.status, query.status) : undefined,
    );
    return this.page(where, query);
  }

  async ofSalon(
    ownerId: string,
    salonId: string,
    query: SalonTimeOffQueryDto,
  ): Promise<TimeOffPageDto> {
    await this.access.requireOwner(ownerId, salonId);
    const inTeam = this.db
      .select({ one: sql`1` })
      .from(salonMembers)
      .where(
        and(
          eq(salonMembers.salonId, salonId),
          eq(salonMembers.hairdresserId, timeOff.hairdresserId),
        ),
      );
    const where = and(
      exists(inTeam),
      query.status ? eq(timeOff.status, query.status) : undefined,
      query.hairdresserId ? eq(timeOff.hairdresserId, query.hairdresserId) : undefined,
      query.from ? gte(timeOff.toDate, query.from) : undefined,
      query.to ? lte(timeOff.fromDate, query.to) : undefined,
    );
    return this.page(where, query);
  }

  async one(id: string): Promise<TimeOffDto> {
    const [item] = await this.rows(eq(timeOff.id, id), { offset: 0, limit: 1 });
    if (!item) throw new AppError('common.not_found');
    return item;
  }

  private async page(where: SQL | undefined, page: PaginationQuery): Promise<TimeOffPageDto> {
    const [[counted], items] = await Promise.all([
      this.db.select({ total: count() }).from(timeOff).where(where),
      this.rows(where, page),
    ]);
    return makePage(items, counted?.total ?? 0, page);
  }

  private async rows(where: SQL | undefined, page: PaginationQuery): Promise<TimeOffDto[]> {
    const conflicts = new QueryBuilder()
      .select({ total: sql`count(*)::int` })
      .from(reservations)
      .innerJoin(places, eq(places.id, reservations.placeId))
      .where(
        and(
          eq(reservations.hairdresserId, timeOff.hairdresserId),
          inArray(reservations.status, ['pending', 'accepted', 'rescheduling']),
          gt(reservations.startsAt, this.clock.now()),
          sql`(${reservations.startsAt} AT TIME ZONE ${places.timezone})::date
            BETWEEN ${timeOff.fromDate} AND ${timeOff.toDate}`,
        ),
      );
    const rows = await this.db
      .select({
        id: timeOff.id,
        type: timeOff.type,
        fromDate: timeOff.fromDate,
        toDate: timeOff.toDate,
        reason: timeOff.reason,
        status: timeOff.status,
        conflictingReservations: sql<number>`${conflicts}`,
        person: {
          id: userProfiles.userId,
          firstName: userProfiles.firstName,
          lastName: userProfiles.lastName,
        },
        avatarKey: files.storageKey,
      })
      .from(timeOff)
      .innerJoin(userProfiles, eq(userProfiles.userId, timeOff.hairdresserId))
      .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
      .where(where)
      .orderBy(desc(timeOff.fromDate), desc(timeOff.id))
      .limit(page.limit)
      .offset(page.offset);
    return rows.map(({ person, avatarKey, ...row }) => ({
      ...row,
      hairdresser: { ...person, avatarUrl: avatarKey && this.fileUrls.publicUrl(avatarKey) },
    }));
  }
}
