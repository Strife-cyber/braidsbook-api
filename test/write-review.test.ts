import 'reflect-metadata';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
let pro: Awaited<ReturnType<typeof t.fixtures.hairdresser>>;
let client: { userId: string; role: 'client' };

beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Reviewed braids');
  pro = await t.fixtures.hairdresser();
  client = { userId: await t.fixtures.user('client', 'Ana'), role: 'client' };
});
afterAll(() => t.stop());

let day = 0;
const booking = (status: string) =>
  t.fixtures.booking({
    clientId: client.userId,
    hairdresserId: pro.id,
    hairstyleId: braids,
    placeId: pro.placeId,
    status,
    startsAt: `2025-03-${String(++day).padStart(2, '0')}T08:00:00Z`,
  });
const write = (id: string, who: Parameters<typeof t.call>[2], body: object) =>
  t.call('PUT', `reservations/${id}/review`, who, body);

test('a client reviews a completed booking, then changes the review', async () => {
  const id = await booking('completed');
  const first = await write(id, client, { rating: 3, comment: ' Fine ' });
  expect(first.statusCode).toBe(200);
  expect(first.json()).toMatchObject({
    id,
    rating: 3,
    comment: 'Fine',
    client: { firstName: 'Ana' },
    hairdresser: { id: pro.id },
    reply: null,
  });
  await t.sql`INSERT INTO review_replies (review_id, replied_by, body) VALUES (${id}, ${pro.id}, 'Thanks')`;
  const second = await write(id, client, { rating: 5 });
  expect(second.json()).toMatchObject({
    rating: 5,
    comment: '',
    createdAt: first.json().createdAt,
    reply: { body: 'Thanks' },
  });
  const listed = (await t.get(`hairdressers/${pro.id}/reviews`)).json();
  expect(listed).toMatchObject({ total: 1, items: [{ id, rating: 5 }] });
  const seen = await t.call('GET', `reservations/${id}`, client);
  expect(seen.json().isReviewed).toBe(true);
});

test('two reviews sent at once leave one', async () => {
  const id = await booking('completed');
  const sent = await Promise.all([1, 2].map((rating) => write(id, client, { rating })));
  expect(sent.map((res) => res.statusCode)).toEqual([200, 200]);
  expect(await t.sql`SELECT 1 FROM reviews WHERE reservation_id = ${id}`).toHaveLength(1);
});

test('only a completed booking of your own, with one to five stars', async () => {
  for (const status of ['pending', 'accepted', 'no_show', 'cancelled']) {
    const res = await write(await booking(status), client, { rating: 5 });
    expect(res.json().code).toBe('reservation.status_conflict');
  }
  const id = await booking('completed');
  const stranger = { userId: await t.fixtures.user('client'), role: 'client' } as const;
  expect((await write(id, stranger, { rating: 5 })).statusCode).toBe(404);
  expect((await write(id, { userId: pro.id, role: 'hairdresser' }, { rating: 5 })).statusCode).toBe(
    403,
  );
  expect((await write(id, undefined, { rating: 5 })).statusCode).toBe(401);
  for (const rating of [0, 6, 4.5]) {
    expect((await write(id, client, { rating })).statusCode).toBe(422);
  }
});
