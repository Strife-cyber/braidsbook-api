import { expect, test } from 'vitest';
import { FixedClock } from '../src/common/clock/clock.js';
import { addMoney, formatMoney, money } from '../src/common/money/money.js';
import { pageQuerySchema, sortSchema, toPage } from '../src/common/pagination/pagination.js';

test('FixedClock can be set and advanced', () => {
  const clock = new FixedClock(new Date('2026-01-01T00:00:00Z'));
  clock.advance(60_000);
  expect(clock.now().toISOString()).toBe('2026-01-01T00:01:00.000Z');
});

test('money rejects floats and mixed currencies', () => {
  expect(() => money(10.5, 'CAD')).toThrow(RangeError);
  expect(() => addMoney(money(1, 'CAD'), money(1, 'EUR'))).toThrow(RangeError);
  expect(addMoney(money(100, 'CAD'), money(250, 'CAD'))).toEqual({ amount: 350, currency: 'CAD' });
});

test('formatMoney respects currency digits and language', () => {
  const norm = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');
  expect(norm(formatMoney(money(4500, 'CAD'), 'en'))).toBe('$45.00');
  expect(norm(formatMoney(money(4500, 'CAD'), 'fr'))).toBe('45,00 $');
  expect(norm(formatMoney(money(15000, 'XAF'), 'fr'))).toContain('15 000');
  expect(formatMoney(money(15000, 'XAF'), 'fr')).not.toMatch(/[,.]\d{2}\b/);
});

test('page query defaults and caps', () => {
  expect(pageQuerySchema.parse({})).toEqual({ offset: 0, limit: 50 });
  expect(pageQuerySchema.parse({ limit: '200' }).limit).toBe(200);
  expect(pageQuerySchema.safeParse({ limit: 201 }).success).toBe(false);
  expect(pageQuerySchema.safeParse({ offset: -1 }).success).toBe(false);
});

test('toPage computes hasNext', () => {
  expect(toPage([1, 2], 5, { offset: 0, limit: 2 }).hasNext).toBe(true);
  expect(toPage([5], 5, { offset: 4, limit: 2 }).hasNext).toBe(false);
});

test('sort accepts only whitelisted fields', () => {
  const sort = sortSchema(['name', 'rating'] as const);
  expect(sort.parse('rating:desc')).toEqual({ field: 'rating', direction: 'desc' });
  expect(sort.safeParse('password:asc').success).toBe(false);
});
