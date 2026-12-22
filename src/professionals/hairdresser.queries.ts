import {
  and,
  eq,
  exists,
  isNull,
  lte,
  notExists,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import type { Db } from '../db/db.module.js';
import {
  hairdresserServices,
  hairdressers,
  reservations,
  reviews,
  salonMembers,
  salonServiceHairdressers,
  salonServices,
  salons,
  subscriptions,
  users,
} from '../db/schema/index.js';

// Suspensions end by themselves, so a past end date counts as active (same rule as sign-in).
export function isActiveUser(now: Date): SQL | undefined {
  return or(
    eq(users.status, 'active'),
    and(eq(users.status, 'suspended'), lte(users.suspendedUntil, now)),
  );
}

// Independents, and staff of a salon that is open for business.
export const worksSomewhere = or(
  isNull(salonMembers.hairdresserId),
  sql`${salons.id} IS NOT NULL`,
) as SQL;

export const hairdresserRating = {
  average: sql<number | null>`(SELECT round(avg(r.rating), 1)::float8 FROM ${reviews} r
    JOIN ${reservations} b ON b.id = r.reservation_id WHERE b.hairdresser_id = ${hairdressers.userId})`,
  count: sql<number>`(SELECT count(*)::int FROM ${reviews} r
    JOIN ${reservations} b ON b.id = r.reservation_id WHERE b.hairdresser_id = ${hairdressers.userId})`,
};

export const completedReservations = sql<number>`(SELECT count(*)::int FROM ${reservations} b
  WHERE b.hairdresser_id = ${hairdressers.userId} AND b.status = 'completed')`;

export const hasPaidPlan = sql<boolean>`EXISTS (SELECT 1 FROM ${subscriptions} sub
  JOIN plans pl ON pl.id = sub.plan_id
  WHERE sub.user_id = ${hairdressers.userId} AND sub.status IN ('trialing', 'active') AND pl.price > 0)`;

// Every service a client can book with a hairdresser: their own when independent, the ones the
// salon gave them when they work in one.
export function offeredServices(db: Db) {
  const activeMembership = db
    .select({ one: sql`1` })
    .from(salonMembers)
    .where(
      and(
        eq(salonMembers.hairdresserId, hairdresserServices.hairdresserId),
        eq(salonMembers.status, 'active'),
      ),
    );
  const own = db
    .select({
      id: hairdresserServices.id,
      hairdresserId: hairdresserServices.hairdresserId,
      hairstyleId: hairdresserServices.hairstyleId,
      price: hairdresserServices.price,
      durationMinutes: hairdresserServices.durationMinutes,
    })
    .from(hairdresserServices)
    .where(notExists(activeMembership));
  const salon = db
    .select({
      id: salonServices.id,
      hairdresserId: salonServiceHairdressers.hairdresserId,
      hairstyleId: salonServices.hairstyleId,
      price: salonServiceHairdressers.price,
      durationMinutes: salonServiceHairdressers.durationMinutes,
    })
    .from(salonServiceHairdressers)
    .innerJoin(salonServices, eq(salonServices.id, salonServiceHairdressers.serviceId))
    .innerJoin(
      salonMembers,
      and(
        eq(salonMembers.hairdresserId, salonServiceHairdressers.hairdresserId),
        eq(salonMembers.salonId, salonServices.salonId),
        eq(salonMembers.status, 'active'),
      ),
    )
    .innerJoin(salons, and(eq(salons.id, salonServices.salonId), eq(salons.status, 'active')));
  return unionAll(own, salon).as('offered');
}

export function offersService(db: Db, hairstyleId?: string): SQL {
  const offered = offeredServices(db);
  return exists(
    db
      .select({ one: sql`1` })
      .from(offered)
      .where(
        and(
          eq(offered.hairdresserId, hairdressers.userId),
          hairstyleId ? eq(offered.hairstyleId, hairstyleId) : undefined,
        ),
      ),
  );
}

// Weekly hours, or special hours still to come.
const calendarHasHours = (calendarId: SQLWrapper, today: string) => sql`(EXISTS (
    SELECT 1 FROM calendar_weekly_hours w WHERE w.calendar_id = ${calendarId})
  OR EXISTS (SELECT 1 FROM calendar_special_hours s
    WHERE s.calendar_id = ${calendarId} AND s.on_date >= ${today}::date))`;

const isOpenOn = (calendarId: SQLWrapper, date: string) => sql`(EXISTS (
    SELECT 1 FROM calendar_special_hours s
    WHERE s.calendar_id = ${calendarId} AND s.on_date = ${date}::date)
  OR EXISTS (SELECT 1 FROM calendar_weekly_hours w WHERE w.calendar_id = ${calendarId}
    AND w.weekday = to_char(${date}::date, 'FMday')::weekday))`;

// Staff without hours of their own follow those of their salon.
export function hasHours(today: string): SQL<boolean> {
  return sql<boolean>`(${calendarHasHours(hairdressers.calendarId, today)}
    OR ${calendarHasHours(salons.calendarId, today)})`;
}

// Works on that date. Says nothing about free slots: bookings are not looked at.
export function worksOn(date: string, today: string): SQL {
  return sql`(NOT EXISTS (SELECT 1 FROM calendar_days_off o WHERE o.on_date = ${date}::date
      AND o.calendar_id IN (${hairdressers.calendarId}, ${salons.calendarId}))
    AND NOT EXISTS (SELECT 1 FROM time_off t WHERE t.hairdresser_id = ${hairdressers.userId}
      AND t.status = 'approved' AND ${date}::date BETWEEN t.from_date AND t.to_date)
    AND (${isOpenOn(hairdressers.calendarId, date)}
      OR (NOT ${calendarHasHours(hairdressers.calendarId, today)}
        AND ${isOpenOn(salons.calendarId, date)})))`;
}
