import { and, count, eq, gte, inArray, lt, or, type SQL, sql } from 'drizzle-orm';
import { moneySchema } from '../../common/money/money.js';
import type { Db } from '../../db/db.module.js';
import {
  countries,
  files,
  places,
  reservations,
  reviews,
  salonMembers,
  salons,
  userProfiles,
} from '../../db/schema/index.js';
import { amount, earnings, fromBookings, type Range, served, within } from './stats.queries.js';
import type { Setting } from './stats-numbers.js';

const dayIn = (timezone: string, instant: SQL | typeof reservations.startsAt) =>
  sql<string>`(${instant} AT TIME ZONE ${timezone}::text)::date::text`;

export async function settingOf(db: Db, salonId: string) {
  const [row] = await db
    .select({ currency: countries.currencyCode, timezone: places.timezone })
    .from(salons)
    .innerJoin(places, eq(places.id, salons.placeId))
    .innerJoin(countries, eq(countries.code, places.countryCode))
    .where(eq(salons.id, salonId));
  return row && { ...row, currency: moneySchema.shape.currency.parse(row.currency) };
}

// Grouped by the first column: the timezone is a parameter, so the expression cannot be repeated.
export function dailyActivity(db: Db, scope: SQL, setting: Setting, range: Range) {
  const isCounted = eq(countries.currencyCode, setting.currency);
  const sumOf = (what: SQL | undefined) =>
    sql<number>`coalesce(sum(${amount}) FILTER (WHERE ${and(isCounted, what)}), 0)::float8`;
  return fromBookings(db, {
    date: dayIn(setting.timezone, reservations.startsAt),
    reservations: sql<number>`(count(*) FILTER
      (WHERE ${reservations.status} NOT IN ('refused', 'cancelled')))::int`,
    revenue: sumOf(served(setting.now)),
    expected: sumOf(inArray(reservations.status, ['accepted', 'completed'])),
  })
    .where(and(scope, within(range)))
    .groupBy(sql`1`);
}

// How many clients were served for the first time, day by day.
export function firstVisits(db: Db, scope: SQL, { timezone, now }: Setting) {
  const perClient = db
    .select({ date: dayIn(timezone, sql`min(${reservations.startsAt})`).as('date') })
    .from(reservations)
    .where(and(scope, served(now)))
    .groupBy(reservations.clientId)
    .as('per_client');
  return db
    .select({ date: perClient.date, clients: count() })
    .from(perClient)
    .groupBy(perClient.date);
}

export function revenueByHairdresser(db: Db, scope: SQL, setting: Setting, range: Range) {
  return earnings(db, { hairdresserId: sql<string>`${reservations.hairdresserId}` })
    .where(
      and(scope, served(setting.now), within(range), eq(countries.currencyCode, setting.currency)),
    )
    .groupBy(reservations.hairdresserId);
}

export function ratingByHairdresser(db: Db, scope: SQL, range: Range) {
  return db
    .select({
      hairdresserId: reservations.hairdresserId,
      average: sql<number>`round(avg(${reviews.rating}), 1)::float8`,
      count: count(),
    })
    .from(reviews)
    .innerJoin(reservations, eq(reservations.id, reviews.reservationId))
    .where(and(scope, gte(reviews.createdAt, range.from), lt(reviews.createdAt, range.until)))
    .groupBy(reservations.hairdresserId);
}

export function teamWith(db: Db, salonId: string, others: string[]) {
  const active = db
    .select({ id: salonMembers.hairdresserId })
    .from(salonMembers)
    .where(and(eq(salonMembers.salonId, salonId), eq(salonMembers.status, 'active')));
  return db
    .select({
      id: userProfiles.userId,
      firstName: userProfiles.firstName,
      lastName: userProfiles.lastName,
      avatarKey: files.storageKey,
    })
    .from(userProfiles)
    .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
    .where(or(inArray(userProfiles.userId, active), inArray(userProfiles.userId, others)));
}

export async function memberCount(db: Db, salonId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(salonMembers)
    .where(eq(salonMembers.salonId, salonId));
  return row?.total ?? 0;
}
