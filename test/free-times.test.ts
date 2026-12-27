import { expect, test } from 'vitest';
import { freeTimes, wallClockIn } from '../src/availability/free-times.js';
import {
  type Calendar,
  datesBetween,
  longestShift,
  shiftsOn,
} from '../src/availability/working-hours.js';

const h = (hour: number) => hour * 60;
const calendar = (input: Partial<Calendar> = {}): Calendar => ({
  weekly: [],
  special: [],
  daysOff: new Set(),
  ...input,
});
// 2030-01-07 is a Monday.
const monday = '2030-01-07';
const nineToFive = calendar({ weekly: [{ weekday: 'monday', start: h(9), end: h(17) }] });

test('weekly hours apply on their weekday only', () => {
  expect(shiftsOn(monday, nineToFive)).toMatchObject([{ start: h(9), end: h(17) }]);
  expect(shiftsOn('2030-01-08', nineToFive)).toEqual([]);
});

test('special hours replace the weekly ones and a day off wins over both', () => {
  const special = [{ date: monday, start: h(20), end: h(22) }];
  expect(shiftsOn(monday, { ...nineToFive, special })).toMatchObject([{ start: h(20) }]);
  const closed = { ...nineToFive, special, daysOff: new Set([monday]) };
  expect(shiftsOn(monday, closed)).toEqual([]);
});

test('salon staff work their own hours while the salon is open', () => {
  const salon = calendar({
    weekly: [
      { weekday: 'monday', start: h(8), end: h(12) },
      { weekday: 'monday', start: h(14), end: h(19) },
    ],
  });
  expect(shiftsOn(monday, nineToFive, salon)).toEqual([
    { start: h(9), end: h(12) },
    { start: h(14), end: h(17) },
  ]);
  // No hours of their own: they follow the salon. A salon without hours limits nothing.
  expect(shiftsOn(monday, calendar(), salon)).toHaveLength(2);
  expect(shiftsOn(monday, nineToFive, calendar())).toHaveLength(1);
  expect(shiftsOn(monday, nineToFive, calendar({ daysOff: new Set([monday]) }))).toEqual([]);
  expect(shiftsOn(monday, calendar({ daysOff: new Set([monday]) }), salon)).toEqual([]);
});

test('the longest shift is what the hairdresser and the salon ever have in common', () => {
  const tuesdays = calendar({ weekly: [{ weekday: 'tuesday', start: h(8), end: h(20) }] });
  const longest = (own: Calendar, salon?: Calendar) =>
    longestShift(monday, wallClockIn('Europe/Paris'), own, salon);
  expect(longest(nineToFive)).toBe(h(8));
  expect(longest(calendar())).toBe(0);
  expect(longest(nineToFive, tuesdays)).toBe(0);
  expect(longest(calendar(), tuesdays)).toBe(h(12));
  // A holiday hides no weekly hours, and one long day counts, however far away.
  const holiday = new Set(datesBetween(monday, '2030-03-31'));
  expect(longest({ ...nineToFive, daysOff: holiday })).toBe(h(8));
  const special = [{ date: '2030-06-05', start: h(6), end: h(20) }];
  expect(longest({ ...nineToFive, special })).toBe(h(14));
  expect(longest({ ...nineToFive, special }, tuesdays)).toBe(0);
  // The clocks move forward on Sunday 2030-03-31: weekly hours are not shorter for it.
  const nights = calendar({ weekly: [{ weekday: 'sunday', start: 0, end: h(4) }] });
  expect(longestShift('2030-03-25', wallClockIn('Europe/Paris'), nights)).toBe(h(4));
});

test('wall-clock times follow the timezone and daylight saving', () => {
  const at = (zone: string, date: string, minutes: number) =>
    new Date(wallClockIn(zone)(date, minutes)).toISOString();
  expect(at('Africa/Douala', '2030-07-01', h(9))).toBe('2030-07-01T08:00:00.000Z');
  expect(at('America/Toronto', '2030-01-07', h(9))).toBe('2030-01-07T14:00:00.000Z');
  // Paris moves its clocks on 2030-03-31.
  expect(at('Europe/Paris', '2030-03-30', h(9))).toBe('2030-03-30T08:00:00.000Z');
  expect(at('Europe/Paris', '2030-03-31', h(9))).toBe('2030-03-31T07:00:00.000Z');
  expect(at('Europe/Paris', '2030-01-07', h(24))).toBe('2030-01-07T23:00:00.000Z');
});

test('a start time needs the whole service free, inside the shift and in the future', () => {
  const minute = 60_000;
  const shift = [{ start: 0, end: h(5) * minute }];
  const hours = (times: number[]) => times.map((time) => time / minute / 60);
  expect(hours(freeTimes(shift, [], 90, -1))).toEqual([0, 1, 2, 3]);
  // Booked from 2:00 to 3:00; ending or starting exactly at its edges is fine.
  const busy = [{ start: h(2) * minute, end: h(3) * minute }];
  expect(hours(freeTimes(shift, busy, 60, -1))).toEqual([0, 1, 3, 4]);
  expect(hours(freeTimes(shift, busy, 90, -1))).toEqual([0, 3]);
  expect(hours(freeTimes(shift, [], 60, h(3) * minute))).toEqual([4]);
  expect(freeTimes(shift, [], 301, -1)).toEqual([]);
});

test('lists every date, month ends included', () => {
  expect(datesBetween('2030-02-27', '2030-03-01')).toEqual([
    '2030-02-27',
    '2030-02-28',
    '2030-03-01',
  ]);
});
