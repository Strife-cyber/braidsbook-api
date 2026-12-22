import { and, count, desc, eq, max, type SQL, sql } from 'drizzle-orm';
import type { Db } from '../../db/db.module.js';
import {
  countries,
  couponRedemptions,
  hairstyles,
  places,
  promoCodeRedemptions,
  reservationCancellations,
  reservations,
  userProfiles,
} from '../../db/schema/index.js';
import { amount, served } from './stats.queries.js';
import type { Setting } from './stats-numbers.js';

// One row per person who booked, with what they did.
export function figuresPerClient(db: Db, scope: SQL, { now, currency }: Setting) {
  const total = (when: SQL | undefined) => sql<number>`(count(*) FILTER (WHERE ${when}))::int`;
  const visit = (pick: 'min' | 'max') =>
    sql<string | null>`${sql.raw(pick)}(${reservations.startsAt}) FILTER (WHERE ${served(now)})`;
  const isPaidHere = and(served(now), eq(countries.currencyCode, currency));
  const cancelledByThem = eq(reservationCancellations.cancelledBy, reservations.clientId);
  return db
    .select({
      clientId: reservations.clientId,
      visits: total(served(now)).as('visits'),
      totalSpent: sql<number>`coalesce(sum(${amount}) FILTER (WHERE ${isPaidHere}), 0)::float8`.as(
        'total_spent',
      ),
      firstVisitAt: visit('min').as('first_visit_at'),
      lastVisitAt: visit('max').as('last_visit_at'),
      cancellations: total(cancelledByThem).as('cancellations'),
      noShows: total(eq(reservations.status, 'no_show')).as('no_shows'),
    })
    .from(reservations)
    .innerJoin(places, eq(places.id, reservations.placeId))
    .innerJoin(countries, eq(countries.code, places.countryCode))
    .leftJoin(couponRedemptions, eq(couponRedemptions.reservationId, reservations.id))
    .leftJoin(promoCodeRedemptions, eq(promoCodeRedemptions.reservationId, reservations.id))
    .leftJoin(reservationCancellations, eq(reservationCancellations.reservationId, reservations.id))
    .where(scope)
    .groupBy(reservations.clientId)
    .as('figures');
}

// Most often first; when equal, the most recent.
export async function favoritesOf(db: Db, scope: SQL | undefined, now: Date) {
  const where = and(scope, served(now));
  const [[hairdresser], [hairstyle]] = await Promise.all([
    db
      .select({
        id: userProfiles.userId,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
      })
      .from(reservations)
      .innerJoin(userProfiles, eq(userProfiles.userId, reservations.hairdresserId))
      .where(where)
      .groupBy(userProfiles.userId)
      .orderBy(desc(count()), desc(max(reservations.startsAt)), userProfiles.userId)
      .limit(1),
    db
      .select({ id: hairstyles.id, name: hairstyles.name })
      .from(reservations)
      .innerJoin(hairstyles, eq(hairstyles.id, reservations.hairstyleId))
      .where(where)
      .groupBy(hairstyles.id)
      .orderBy(desc(count()), desc(max(reservations.startsAt)), hairstyles.id)
      .limit(1),
  ]);
  return { favoriteHairdresser: hairdresser ?? null, favoriteHairstyle: hairstyle ?? null };
}
