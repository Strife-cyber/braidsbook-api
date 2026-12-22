import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { summarize } from '../src/reviews/review-summary.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let hairdresser: { id: string; placeId: string };
let salon: { id: string; ownerId: string; placeId: string };
let atSalon: string;

beforeAll(async () => {
  t = await startTestApp();
  const f = t.fixtures;
  hairdresser = await f.hairdresser({ firstName: 'Hana', lastName: 'Diop' });
  salon = await f.salon();
  const clientId = await f.user('client', 'Clara', 'Mba');
  const avatar = await f.file('avatars/clara.webp');
  await t.sql`UPDATE user_profiles SET avatar_file_id = ${avatar.id} WHERE user_id = ${clientId}`;
  const hairstyleId = await f.hairstyle('Braids R');
  const base = { clientId, hairdresserId: hairdresser.id, hairstyleId };
  const own = { ...base, placeId: hairdresser.placeId };
  await f.booking({ ...own, rating: 5, comment: 'Great', reviewedAt: '2026-03-01T00:00:00Z' });
  await f.booking(own);
  atSalon = await f.booking({
    ...base,
    placeId: salon.placeId,
    salonId: salon.id,
    rating: 2,
    comment: 'Late',
    reviewedAt: '2026-04-01T00:00:00Z',
  });
  await t.sql`INSERT INTO review_replies (review_id, replied_by, body, replied_at)
    VALUES (${atSalon}, ${salon.ownerId}, 'Sorry', '2026-04-02T00:00:00Z')`;
});

afterAll(() => t.stop());

test('reviews of a hairdresser are public, newest first, with the reply', async () => {
  const res = await t.get(`hairdressers/${hairdresser.id}/reviews`);
  expect(res.statusCode).toBe(200);
  const body = res.json();
  expect(body).toMatchObject({ total: 2, hasNext: false });
  expect(body.items[0]).toEqual({
    id: atSalon,
    rating: 2,
    comment: 'Late',
    createdAt: '2026-04-01T00:00:00.000Z',
    client: {
      firstName: 'Clara',
      lastName: 'Mba',
      avatarUrl: 'http://localhost:9000/braidsbook/avatars/clara.webp',
    },
    hairdresser: { id: hairdresser.id, firstName: 'Hana', lastName: 'Diop' },
    hairstyleName: 'Braids R',
    reply: { body: 'Sorry', repliedAt: '2026-04-02T00:00:00.000Z' },
  });
  expect(body.items[1]).toMatchObject({ rating: 5, comment: 'Great', reply: null });
});

test('reviews are paged and filtered by rating', async () => {
  const url = `hairdressers/${hairdresser.id}/reviews`;
  expect((await t.get(`${url}?limit=1`)).json()).toMatchObject({ total: 2, hasNext: true });
  const five = (await t.get(`${url}?rating=5`)).json();
  expect(five.total).toBe(1);
  expect(five.items[0].comment).toBe('Great');
  expect((await t.get(`${url}?rating=6`)).statusCode).toBe(422);
});

test('a salon has only the reviews of its own bookings, and a summary', async () => {
  const body = (await t.get(`salons/${salon.id}/reviews`)).json();
  expect(body.items.map((item: { id: string }) => item.id)).toEqual([atSalon]);
  const summary = await t.get(`salons/${salon.id}/reviews/summary`);
  expect(summary.statusCode).toBe(200);
  expect(summary.json()).toEqual({
    average: 2,
    total: 1,
    distribution: { 1: 0, 2: 1, 3: 0, 4: 0, 5: 0 },
  });
});

test('unknown and malformed ids', async () => {
  for (const path of [
    'hairdressers/ID/reviews',
    'salons/ID/reviews',
    'salons/ID/reviews/summary',
  ]) {
    expect((await t.get(path.replace('ID', uuidv7()))).statusCode).toBe(404);
    expect((await t.get(path)).statusCode).toBe(422);
  }
});

test('a summary rounds to one decimal and has no average without reviews', () => {
  expect(summarize([]).average).toBeNull();
  const summary = summarize([
    { rating: 5, count: 2 },
    { rating: 4, count: 1 },
  ]);
  expect(summary).toMatchObject({ average: 4.7, total: 3 });
});
