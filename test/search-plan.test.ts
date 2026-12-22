import { expect, test } from 'vitest';
import {
  openingTime,
  radiusAt,
  searchEnd,
  searchSettings,
  widenings,
} from '../src/booking/search/search-plan.js';

const settings = searchSettings.fallback;
const now = new Date('2030-01-07T08:00:00Z');
const inHours = (hours: number) => new Date(now.getTime() + hours * 3_600_000);

test('the search waits four hours, or starts at once when the appointment is close', () => {
  expect(openingTime(now, inHours(48), settings)).toEqual(inHours(4));
  expect(openingTime(now, inHours(6), settings)).toEqual(now);
  expect(openingTime(now, inHours(3), settings)).toEqual(now);
  expect(openingTime(now, inHours(2), settings)).toBeNull();
});

test('it lasts forty minutes, and ends two hours before the appointment', () => {
  expect(searchEnd(now, inHours(48), settings)).toEqual(inHours(40 / 60));
  expect(searchEnd(now, inHours(2.5), settings)).toEqual(inHours(0.5));
  expect(searchEnd(now, inHours(2), settings)).toBeNull();
});

test('the radius grows in equal parts and the largest one gets its share of time', () => {
  const until = inHours(1);
  const steps = widenings(now, until, settings);
  expect(steps.map((step) => step.radiusKm)).toEqual([5, 10, 15, 20, 25, 30]);
  expect(steps.at(-1)?.at).toEqual(inHours(50 / 60));
  expect(radiusAt(now, now, until, settings)).toBe(5);
  expect(radiusAt(inHours(0.5), now, until, settings)).toBe(20);
  expect(radiusAt(inHours(2), now, until, settings)).toBe(30);
  const uneven = { ...settings, startKm: 5, stepKm: 10, maxKm: 12 };
  expect(widenings(now, until, uneven).map((step) => step.radiusKm)).toEqual([5, 12]);
});
