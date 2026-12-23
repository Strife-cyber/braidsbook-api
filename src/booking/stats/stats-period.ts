import { z } from 'zod';

export const STATS_PERIODS = ['week', 'month', 'year'] as const;
export type StatsPeriod = (typeof STATS_PERIODS)[number];
export const statsPeriodSchema = z.enum(STATS_PERIODS).meta({ id: 'StatsPeriod' });

const DAY_MS = 86_400_000;
const text = (time: number) => new Date(time).toISOString().slice(0, 10);

export const addDays = (date: string, days: number) => text(Date.parse(date) + days * DAY_MS);

// The period that contains `today` and the one before it, as dates; `next` is the day after it
// ends. Weeks start on Monday.
export function periodAround(type: StatsPeriod, today: string) {
  const day = new Date(today);
  const [year, month] = [day.getUTCFullYear(), day.getUTCMonth()];
  if (type === 'week') {
    const monday = day.getTime() - ((day.getUTCDay() + 6) % 7) * DAY_MS;
    return bounds(monday - 7 * DAY_MS, monday, monday + 7 * DAY_MS);
  }
  if (type === 'month') {
    return bounds(
      Date.UTC(year, month - 1, 1),
      Date.UTC(year, month, 1),
      Date.UTC(year, month + 1, 1),
    );
  }
  return bounds(Date.UTC(year - 1, 0, 1), Date.UTC(year, 0, 1), Date.UTC(year + 1, 0, 1));
}

const bounds = (previous: number, from: number, next: number) => ({
  previousFrom: text(previous),
  from: text(from),
  to: text(next - DAY_MS),
  next: text(next),
});

// Null when there is nothing to compare with.
export const trendPercent = (current: number, previous: number): number | null =>
  previous > 0 ? Math.round(((current - previous) / previous) * 1000) / 10 : null;
