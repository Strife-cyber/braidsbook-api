import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;

// A spot no other test file uses.
const spot = { latitude: -50, longitude: 70 };
const near = `latitude=${spot.latitude}&longitude=${spot.longitude}`;
let braids: string;
let twists: string;
let alpha: { id: string; ownerId: string; placeId: string };
let beta: typeof alpha;
let braidsService: string;
let staff: { id: string };
let logo: { id: string; url: string };

const list = async (query = '') => {
  const res = await t.get(`salons?${near}&${query}`);
  expect(res.statusCode).toBe(200);
  return res.json();
};
const names = (body: { items: { name: string }[] }) => body.items.map((item) => item.name);

beforeAll(async () => {
  t = await startTestApp();
  const f = t.fixtures;
  braids = await f.hairstyle('Braids S');
  twists = await f.hairstyle('Twists S');
  alpha = await f.salon({ name: 'Alpha 100%', ...spot });
  beta = await f.salon({ name: 'Beta', ...spot, latitude: -50.05 });
  const closed = await f.salon({ name: 'Closed', ...spot });
  await t.sql`UPDATE salons SET status = 'closed' WHERE id = ${closed.id}`;
  const orphan = await f.salon({ name: 'Blocked owner', ...spot });
  await t.sql`UPDATE users SET status = 'blocked' WHERE id = ${orphan.ownerId}`;
  logo = await f.file();
  await t.sql`UPDATE salons SET logo_file_id = ${logo.id}, created_at = '2026-01-01' WHERE id = ${alpha.id}`;

  staff = await f.hairdresser({ firstName: 'Staff' });
  const pending = await f.hairdresser({ firstName: 'Pending' });
  const blocked = await f.hairdresser({ firstName: 'Blocked' });
  await f.member(alpha.id, staff.id);
  await f.member(alpha.id, pending.id, 'pending');
  await f.member(alpha.id, blocked.id);
  await t.sql`UPDATE users SET status = 'blocked' WHERE id = ${blocked.id}`;
  braidsService = await f.salonService(alpha.id, braids, [staff.id, pending.id, blocked.id]);
  await f.salonService(alpha.id, twists);
  await f.salonService(beta.id, twists);

  const clientId = await f.user('client');
  const review = (salon: typeof alpha, rating: number) =>
    f.booking({
      clientId,
      hairdresserId: staff.id,
      hairstyleId: braids,
      placeId: salon.placeId,
      salonId: salon.id,
      rating,
    });
  await review(alpha, 3);
  await review(beta, 5);
});

afterAll(() => t.stop());

test('recommended starts with the salons whose owner pays for a plan', async () => {
  const paid = async () =>
    (await list('sort=recommended')).items.map((item: { name: string; hasPaidPlan: boolean }) => [
      item.name,
      item.hasPaidPlan,
    ]);
  const bestRatedFirst = [
    ['Beta', false],
    ['Alpha 100%', false],
  ];
  expect(await paid()).toEqual(bestRatedFirst);
  await t.fixtures.teamLimit(alpha.ownerId, 5);
  expect(await paid()).toEqual([
    ['Alpha 100%', true],
    ['Beta', false],
  ]);
  await t.sql`UPDATE subscriptions SET status = 'canceled' WHERE user_id = ${alpha.ownerId}`;
  expect(await paid()).toEqual(bestRatedFirst);
});

test('open salons are listed with rating, logo and services', async () => {
  const body = await list('sort=distance');
  expect(names(body)).toEqual(['Alpha 100%', 'Beta']);
  expect(body).toMatchObject({ total: 2, hasNext: false });
  expect(body.items[0]).toMatchObject({
    id: alpha.id,
    logoUrl: logo.url,
    coverUrl: null,
    distanceKm: 0,
    rating: { average: 3, count: 1 },
    place: { id: alpha.placeId, latitude: -50, longitude: 70 },
    serviceCount: 2,
    services: [
      { name: 'Braids S', price: { amount: 6000, currency: 'EUR' } },
      { name: 'Twists S' },
    ],
  });
});

test('salons are filtered, sorted and paged', async () => {
  expect(names(await list())).toEqual(['Beta', 'Alpha 100%']);
  expect(names(await list('sort=newest'))).toEqual(['Beta', 'Alpha 100%']);
  expect(names(await list('sort=name'))).toEqual(['Alpha 100%', 'Beta']);
  expect(names(await list('search=100%25'))).toEqual(['Alpha 100%']);
  expect(names(await list('minRating=4'))).toEqual(['Beta']);
  expect(names(await list('radiusKm=2'))).toEqual(['Alpha 100%']);
  expect(names(await list(`hairstyleId=${braids}`))).toEqual(['Alpha 100%']);
  const page = await list('sort=name&limit=1');
  expect(page).toMatchObject({ total: 2, hasNext: true });
});

test('a bad query is a validation problem', async () => {
  for (const query of ['longitude=1', 'sort=distance', 'sort=popular', 'hairstyleId=1']) {
    expect((await t.get(`salons?${query}`)).statusCode).toBe(422);
  }
});

test('the public profile has contact, hours, active team and services', async () => {
  const res = await t.get(`salons/${alpha.id}`);
  expect(res.statusCode).toBe(200);
  const body = res.json();
  expect(body).toMatchObject({
    name: 'Alpha 100%',
    description: 'Nice salon',
    phone: '+33100000000',
    email: `${alpha.id}@example.com`,
  });
  expect(body.openingHours).toHaveLength(3);
  expect(body.hairdressers).toEqual([
    {
      id: staff.id,
      firstName: 'Staff',
      lastName: 'Ndiaye',
      avatarUrl: null,
      rating: { average: 4, count: 2 },
      specialties: ['Braids S'],
    },
  ]);
  expect(body.services).toHaveLength(2);
});

test('the catalogue gives each active hairdresser their own price', async () => {
  const res = await t.get(`salons/${alpha.id}/services`);
  expect(res.statusCode).toBe(200);
  const [first, second] = res.json();
  expect(first).toMatchObject({
    id: braidsService,
    hairstyleId: braids,
    description: 'Described',
    price: { amount: 6000, currency: 'EUR' },
    durationMinutes: 120,
  });
  expect(first.hairdressers).toEqual([
    expect.objectContaining({
      id: staff.id,
      price: { amount: 6500, currency: 'EUR' },
      durationMinutes: 150,
    }),
  ]);
  expect(second.hairdressers).toEqual([]);
});

test('closed, orphaned and unknown salons are not found', async () => {
  const hidden = await t.sql`SELECT s.id FROM salons s JOIN places p ON p.id = s.place_id
    WHERE s.name IN ('Closed', 'Blocked owner') AND ST_Y(p.location::geometry) = -50`;
  expect(hidden).toHaveLength(2);
  for (const id of [uuidv7(), ...hidden.map((row) => row.id)]) {
    for (const path of [`salons/${id}`, `salons/${id}/services`]) {
      const res = await t.get(path);
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe('common.not_found');
    }
  }
  expect((await t.get('salons/nope')).statusCode).toBe(422);
});
