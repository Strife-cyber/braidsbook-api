import type { SQL } from 'drizzle-orm';
import { dateIn, wallClockIn } from '../../availability/free-times.js';
import type { Money } from '../../common/money/money.js';
import type { Db } from '../../db/db.module.js';
import { reservationStatus } from '../../db/schema/index.js';
import type { StatsDto } from './stats.contracts.js';
import { clientsOf, countByStatus, ratingIn, revenueOf, topServices } from './stats.queries.js';
import { periodAround, type StatsPeriod, trendPercent } from './stats-period.js';

export type Setting = { currency: Money['currency']; timezone: string; now: Date };

// The instant a day starts where the work is done.
export function midnightIn(timezone: string) {
  const toInstant = wallClockIn(timezone);
  return (date: string) => new Date(toInstant(date, 0));
}

export function rangesOf(type: StatsPeriod, { timezone, now }: Setting) {
  const { from, to, next, previousFrom } = periodAround(type, dateIn(timezone, now.getTime()));
  const midnight = midnightIn(timezone);
  const range = { from: midnight(from), until: midnight(next) };
  return {
    period: { type, from, to },
    range,
    before: { from: midnight(previousFrom), until: range.from },
  };
}

export function statusTotals(rows: { status: string; total: number }[]): StatsDto['reservations'] {
  const countOf = (status: string) => rows.find((row) => row.status === status)?.total ?? 0;
  return {
    total: rows.reduce((sum, row) => sum + row.total, 0),
    byStatus: Object.fromEntries(
      reservationStatus.enumValues.map((status) => [status, countOf(status)]),
    ) as StatsDto['reservations']['byStatus'],
  };
}

// What a hairdresser and a salon both want to know about a period.
export async function numbersOf(
  db: Db,
  scope: SQL,
  setting: Setting,
  { period, range, before }: ReturnType<typeof rangesOf>,
): Promise<Omit<StatsDto, 'upcoming'>> {
  const { currency, now } = setting;
  const [revenue, previous, statuses, clients, rating, top] = await Promise.all([
    revenueOf(db, scope, now, currency, range),
    revenueOf(db, scope, now, currency, before),
    countByStatus(db, scope, range),
    clientsOf(db, scope, now, range),
    ratingIn(db, scope, range),
    topServices(db, scope, now, currency, range),
  ]);
  const money = (amount: number) => ({ amount, currency });
  return {
    period,
    revenue: {
      total: money(revenue),
      previous: money(previous),
      trendPercent: trendPercent(revenue, previous),
    },
    reservations: statusTotals(statuses),
    clients,
    rating,
    topServices: top.map((row) => ({ ...row, revenue: money(row.revenue) })),
  };
}
