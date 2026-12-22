import { and, asc, count, desc, eq, gt, gte, lt, lte, or, type SQL, sql } from 'drizzle-orm';
import type { Db } from '../../db/db.module.js';
import {
  countries,
  couponRedemptions,
  hairstyles,
  places,
  promoCodeRedemptions,
  reservations,
  reviews,
  userProfiles,
} from '../../db/schema/index.js';

export type Range = { from: Date; until: Date };

const within = ({ from, until }: Range) =>
  and(gte(reservations.startsAt, from), lt(reservations.startsAt, until));

// Took place: completed, or accepted and its time has come (it completes by itself a day later).
const served = (hairdresserId: string, now: Date) =>
  and(
    eq(reservations.hairdresserId, hairdresserId),
    or(
      eq(reservations.status, 'completed'),
      and(eq(reservations.status, 'accepted'), lte(reservations.startsAt, now)),
    ),
  );

const earned = sql<number>`coalesce(sum(${reservations.price} + ${reservations.travelFee}
  - coalesce(${couponRedemptions.amount}, ${promoCodeRedemptions.amount}, 0)), 0)::float8`;

// Money in one currency only: amounts of a country they left cannot be added up.
function earnings<T extends Record<string, SQL.Aliased | SQL | typeof hairstyles.id>>(
  db: Db,
  columns: T,
) {
  return db
    .select({ ...columns, revenue: earned, count: count() })
    .from(reservations)
    .innerJoin(places, eq(places.id, reservations.placeId))
    .innerJoin(countries, eq(countries.code, places.countryCode))
    .innerJoin(hairstyles, eq(hairstyles.id, reservations.hairstyleId))
    .leftJoin(couponRedemptions, eq(couponRedemptions.reservationId, reservations.id))
    .leftJoin(promoCodeRedemptions, eq(promoCodeRedemptions.reservationId, reservations.id));
}

export async function revenueOf(db: Db, who: string, now: Date, currency: string, range: Range) {
  const [row] = await earnings(db, {}).where(
    and(served(who, now), within(range), eq(countries.currencyCode, currency)),
  );
  return row?.revenue ?? 0;
}

export function topServices(db: Db, who: string, now: Date, currency: string, range: Range) {
  return earnings(db, { hairstyleId: hairstyles.id, name: sql<string>`${hairstyles.name}` })
    .where(and(served(who, now), within(range), eq(countries.currencyCode, currency)))
    .groupBy(hairstyles.id)
    .orderBy(desc(count()), asc(hairstyles.id))
    .limit(5);
}

export function countByStatus(db: Db, who: string, range: Range) {
  return db
    .select({ status: reservations.status, total: count() })
    .from(reservations)
    .where(and(eq(reservations.hairdresserId, who), within(range)))
    .groupBy(reservations.status);
}

export async function clientsOf(db: Db, who: string, now: Date, range: Range) {
  const perClient = db
    .select({
      visits: count().as('visits'),
      isNew: sql<boolean>`min(${reservations.startsAt}) >= ${range.from.toISOString()}`.as(
        'is_new',
      ),
    })
    .from(reservations)
    .where(and(served(who, now), lt(reservations.startsAt, range.until)))
    .groupBy(reservations.clientId)
    .having(sql`max(${reservations.startsAt}) >= ${range.from.toISOString()}`)
    .as('per_client');
  const [row] = await db
    .select({
      total: count(),
      recurring: sql<number>`(count(*) FILTER (WHERE ${perClient.visits} >= 2))::int`,
      new: sql<number>`(count(*) FILTER (WHERE ${perClient.isNew}))::int`,
    })
    .from(perClient);
  return row ?? { total: 0, recurring: 0, new: 0 };
}

export async function ratingIn(db: Db, who: string, range: Range) {
  const [row] = await db
    .select({
      average: sql<number | null>`round(avg(${reviews.rating}), 1)::float8`,
      count: count(),
    })
    .from(reviews)
    .innerJoin(reservations, eq(reservations.id, reviews.reservationId))
    .where(
      and(
        eq(reservations.hairdresserId, who),
        gte(reviews.createdAt, range.from),
        lt(reviews.createdAt, range.until),
      ),
    );
  return row ?? { average: null, count: 0 };
}

export function nextAppointments(db: Db, who: string, now: Date) {
  return db
    .select({
      reservationId: reservations.id,
      startsAt: reservations.startsAt,
      firstName: userProfiles.firstName,
      lastName: userProfiles.lastName,
      hairstyleName: hairstyles.name,
    })
    .from(reservations)
    .innerJoin(userProfiles, eq(userProfiles.userId, reservations.clientId))
    .innerJoin(hairstyles, eq(hairstyles.id, reservations.hairstyleId))
    .where(
      and(
        eq(reservations.hairdresserId, who),
        eq(reservations.status, 'accepted'),
        gt(reservations.startsAt, now),
      ),
    )
    .orderBy(asc(reservations.startsAt), asc(reservations.id))
    .limit(5);
}
