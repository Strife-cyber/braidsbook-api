import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, inArray, type SQL, sql } from 'drizzle-orm';
import { Clock } from '../../common/clock/clock.js';
import { FileUrls } from '../../common/files/file-urls.js';
import { moneySchema } from '../../common/money/money.js';
import { DB, type Db } from '../../db/db.module.js';
import {
  countries,
  files,
  hairstyles,
  places,
  reservations,
  userProfiles,
} from '../../db/schema/index.js';
import type {
  Grouping,
  PlatformStatsDto,
  PlatformStatsQueryDto,
} from './platform-stats.contracts.js';
import { earnings, fromBookings, served } from './stats.queries.js';
import { statusTotals } from './stats-numbers.js';

const TOP = 10;
const FORMATS: Record<Grouping, string> = { day: 'YYYY-MM-DD', month: 'YYYY-MM', year: 'YYYY' };
const localTime = sql`(${reservations.startsAt} AT TIME ZONE ${places.timezone})`;
const currency = sql<string>`${countries.currencyCode}`;
type Earned = { currency: string; revenue: number };

// The whole platform, for administrators.
@Injectable()
export class PlatformStatsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly fileUrls: FileUrls,
  ) {}

  async read({ from, to, groupBy }: PlatformStatsQueryDto): Promise<PlatformStatsDto> {
    const inRange = sql`${localTime}::date BETWEEN ${from}::date AND ${to}::date`;
    const wasServed = sql`${and(inRange, served(this.clock.now()))}`;
    const [statuses, rows, topHairdressers, topHairstyles] = await Promise.all([
      fromBookings(this.db, { status: sql<string>`${reservations.status}` })
        .where(inRange)
        .groupBy(reservations.status),
      earnings(this.db, {
        period: sql<string>`to_char(${localTime}, ${FORMATS[groupBy]})`,
        currency,
      })
        .where(wasServed)
        .groupBy(sql`1`, sql`2`)
        .orderBy(sql`1`, sql`2`),
      this.topHairdressers(wasServed),
      this.topHairstyles(wasServed),
    ]);
    const periods = [...new Set(rows.map((row) => row.period))].map((period) => {
      const mine = rows.filter((row) => row.period === period);
      return { period, served: totalOf(mine), revenue: perCurrency(mine) };
    });
    return {
      reservations: statusTotals(statuses.map((row) => ({ status: row.status, total: row.count }))),
      served: totalOf(rows),
      revenue: perCurrency(rows),
      periods,
      topHairdressers,
      topHairstyles,
    };
  }

  private async topHairdressers(where: SQL): Promise<PlatformStatsDto['topHairdressers']> {
    const top = await this.db
      .select({
        id: userProfiles.userId,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
        avatarKey: files.storageKey,
        served: count(),
      })
      .from(reservations)
      .innerJoin(places, eq(places.id, reservations.placeId))
      .innerJoin(userProfiles, eq(userProfiles.userId, reservations.hairdresserId))
      .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
      .where(where)
      .groupBy(userProfiles.userId, files.id)
      .orderBy(desc(count()), asc(userProfiles.userId))
      .limit(TOP);
    const ids = top.map(({ id }) => id);
    const earned = await earnings(this.db, {
      hairdresserId: sql<string>`${reservations.hairdresserId}`,
      currency,
    })
      .where(and(where, inArray(reservations.hairdresserId, ids)))
      .groupBy(reservations.hairdresserId, countries.currencyCode);
    return top.map(({ avatarKey, ...person }) => ({
      ...person,
      avatarUrl: avatarKey && this.fileUrls.publicUrl(avatarKey),
      revenue: perCurrency(earned.filter((row) => row.hairdresserId === person.id)),
    }));
  }

  private topHairstyles(where: SQL): Promise<PlatformStatsDto['topHairstyles']> {
    return this.db
      .select({
        id: hairstyles.id,
        name: hairstyles.name,
        isOfficial: hairstyles.isOfficial,
        served: count(),
      })
      .from(reservations)
      .innerJoin(places, eq(places.id, reservations.placeId))
      .innerJoin(hairstyles, eq(hairstyles.id, reservations.hairstyleId))
      .where(where)
      .groupBy(hairstyles.id)
      .orderBy(desc(count()), asc(hairstyles.id))
      .limit(TOP);
  }
}

const totalOf = (rows: { count: number }[]) => rows.reduce((sum, row) => sum + row.count, 0);

function perCurrency(rows: Earned[]) {
  const sums = new Map<string, number>();
  for (const row of rows) sums.set(row.currency, (sums.get(row.currency) ?? 0) + row.revenue);
  return [...sums]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([code, amount]) => moneySchema.parse({ amount, currency: code }));
}
