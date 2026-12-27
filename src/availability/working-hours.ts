import type { weekday } from '../db/schema/index.js';
import type { ToInstant } from './free-times.js';

type Weekday = (typeof weekday.enumValues)[number];

// Minutes since midnight on the wall clock of the place.
export type Shift = { start: number; end: number };

export type Calendar = {
  weekly: (Shift & { weekday: Weekday })[];
  special: (Shift & { date: string })[];
  daysOff: Set<string>;
};

const WEEKDAYS: Weekday[] = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

const DAY_MS = 86_400_000;

export function datesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let day = Date.parse(from); day <= Date.parse(to); day += DAY_MS) {
    dates.push(new Date(day).toISOString().slice(0, 10));
  }
  return dates;
}

const hasHours = (calendar: Calendar) => calendar.weekly.length + calendar.special.length > 0;

// A day off wins over special hours, which replace the weekly ones.
function openOn(calendar: Calendar, date: string): Shift[] {
  if (calendar.daysOff.has(date)) return [];
  const special = calendar.special.filter((shift) => shift.date === date);
  if (special.length > 0) return special;
  const weekday = WEEKDAYS[new Date(date).getUTCDay()];
  return calendar.weekly.filter((shift) => shift.weekday === weekday);
}

function common(a: Shift[], b: Shift[]): Shift[] {
  return a
    .flatMap((x) =>
      b.map((y) => ({ start: Math.max(x.start, y.start), end: Math.min(x.end, y.end) })),
    )
    .filter((shift) => shift.end > shift.start);
}

// Salon staff work their own hours while the salon is open; without hours of their own they follow
// the salon. A salon that never entered its hours only blocks its days off.
export function shiftsOn(date: string, own: Calendar, salon?: Calendar): Shift[] {
  if (!salon) return openOn(own, date);
  if (salon.daysOff.has(date)) return [];
  if (!hasHours(salon)) return openOn(own, date);
  if (!hasHours(own)) return own.daysOff.has(date) ? [] : openOn(salon, date);
  return common(openOn(own, date), openOn(salon, date));
}

// In minutes, from `today` on; 0 when they never work. The week after the last special hours and
// days off shows the plain weekly hours, without the one night a year that is an hour longer.
export function longestShift(
  today: string,
  at: ToInstant,
  own: Calendar,
  salon?: Calendar,
): number {
  const calendars = salon ? [own, salon] : [own];
  const special = calendars
    .flatMap((calendar) => calendar.special.map(({ date }) => date))
    .filter((date) => date >= today);
  const daysOff = calendars.flatMap((calendar) => [...calendar.daysOff]);
  const last = [...special, ...daysOff].reduce((a, b) => (a > b ? a : b), today);
  const dayAfter = (days: number) =>
    new Date(Date.parse(last) + days * DAY_MS).toISOString().slice(0, 10);
  const weekly = datesBetween(dayAfter(1), dayAfter(7))
    .flatMap((date) => shiftsOn(date, own, salon))
    .map(({ start, end }) => end - start);
  // On a real date the clocks may change during the shift.
  const dated = [...new Set(special)].flatMap((date) =>
    shiftsOn(date, own, salon).map(({ start, end }) => (at(date, end) - at(date, start)) / 60_000),
  );
  return Math.max(0, ...weekly, ...dated);
}
