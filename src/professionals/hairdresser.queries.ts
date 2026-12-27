import {
  and,
  type Column,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNull,
  lte,
  notExists,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { alias, QueryBuilder, unionAll } from 'drizzle-orm/pg-core';
import type { Db } from '../db/db.module.js';
import {
  calendarDaysOff,
  calendarSpecialHours,
  calendarWeeklyHours,
  hairdresserServices,
  hairdressers,
  plans,
  reservations,
  salonMembers,
  salonServiceHairdressers,
  salonServices,
  salons,
  subscriptions,
  timeOff,
  users,
} from '../db/schema/index.js';
import { ratingOf } from './rating.queries.js';

// Suspensions end by themselves, so a past end date counts as active (same rule as sign-in).
export function isActiveUser(
  now: Date,
  user: { status: Column; suspendedUntil: Column } = users,
): SQL | undefined {
  return or(
    eq(user.status, 'active'),
    and(eq(user.status, 'suspended'), lte(user.suspendedUntil, now)),
  );
}

// Independents, and staff of a salon that is open for business.
export const worksSomewhere = or(
  isNull(salonMembers.hairdresserId),
  sql`${salons.id} IS NOT NULL`,
) as SQL;

export const hairdresserRating = ratingOf('hairdresserId', hairdressers.userId);

const query = new QueryBuilder();
const booking = alias(reservations, 'b');

export const completedReservations = sql<number>`${query
  .select({ total: sql`count(*)::int` })
  .from(booking)
  .where(and(eq(booking.hairdresserId, hairdressers.userId), eq(booking.status, 'completed')))}`;

export const hasPaidPlan = (userId: Column) =>
  sql<boolean>`${exists(
    query
      .select({ one: sql`1` })
      .from(subscriptions)
      .innerJoin(plans, eq(plans.id, subscriptions.planId))
      .where(
        and(
          eq(subscriptions.userId, userId),
          inArray(subscriptions.status, ['trialing', 'active']),
          gt(plans.price, 0),
        ),
      ),
  )}`;

// Someone who works in a salon keeps their own services, but clients cannot book them.
export const ownServiceIsOffered = notExists(
  query
    .select({ one: sql`1` })
    .from(salonMembers)
    .where(
      and(
        eq(salonMembers.hairdresserId, hairdresserServices.hairdresserId),
        eq(salonMembers.status, 'active'),
      ),
    ),
);

// Every service a client can book with a hairdresser: their own when independent, the ones the
// salon gave them when they work in one.
export function offeredServices(db: Db) {
  const own = db
    .select({
      id: hairdresserServices.id,
      hairdresserId: hairdresserServices.hairdresserId,
      hairstyleId: hairdresserServices.hairstyleId,
      price: hairdresserServices.price,
      durationMinutes: hairdresserServices.durationMinutes,
    })
    .from(hairdresserServices)
    .where(ownServiceIsOffered);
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

const weeklyHours = (calendarId: Column, date?: string) =>
  exists(
    query
      .select({ one: sql`1` })
      .from(calendarWeeklyHours)
      .where(
        and(
          eq(calendarWeeklyHours.calendarId, calendarId),
          date
            ? sql`${calendarWeeklyHours.weekday} = to_char(${date}::date, 'FMday')::weekday`
            : undefined,
        ),
      ),
  );

const specialHours = (calendarId: Column, when: SQL) =>
  exists(
    query
      .select({ one: sql`1` })
      .from(calendarSpecialHours)
      .where(and(eq(calendarSpecialHours.calendarId, calendarId), when)),
  );

// Weekly hours, or special hours still to come.
const calendarHasHours = (calendarId: Column, today: string) =>
  or(weeklyHours(calendarId), specialHours(calendarId, gte(calendarSpecialHours.onDate, today)));

const isOpenOn = (calendarId: Column, date: string) =>
  or(
    specialHours(calendarId, eq(calendarSpecialHours.onDate, date)),
    weeklyHours(calendarId, date),
  );

// Staff without hours of their own follow those of their salon.
export function hasHours(today: string): SQL<boolean> {
  return sql<boolean>`(${calendarHasHours(hairdressers.calendarId, today)}
    OR ${calendarHasHours(salons.calendarId, today)})`;
}

// Works on that date. Says nothing about free slots: bookings are not looked at.
export function worksOn(date: string, today: string): SQL {
  const dayOff = query
    .select({ one: sql`1` })
    .from(calendarDaysOff)
    .where(
      and(
        eq(calendarDaysOff.onDate, date),
        or(
          eq(calendarDaysOff.calendarId, hairdressers.calendarId),
          eq(calendarDaysOff.calendarId, salons.calendarId),
        ),
      ),
    );
  const away = query
    .select({ one: sql`1` })
    .from(timeOff)
    .where(
      and(
        eq(timeOff.hairdresserId, hairdressers.userId),
        eq(timeOff.status, 'approved'),
        lte(timeOff.fromDate, date),
        gte(timeOff.toDate, date),
      ),
    );
  return sql`(${notExists(dayOff)} AND ${notExists(away)}
    AND (${isOpenOn(hairdressers.calendarId, date)}
      OR (NOT ${calendarHasHours(hairdressers.calendarId, today)}
        AND ${isOpenOn(salons.calendarId, date)})))`;
}
