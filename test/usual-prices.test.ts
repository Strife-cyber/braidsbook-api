import 'reflect-metadata';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
beforeAll(async () => {
  t = await startTestApp();
});
afterAll(() => t.stop());

type Usual = { hairstyleId: string; price: object; durationMinutes: number };
// The database is shared by all test files, so only this test's hairstyle is looked at.
async function usual(hairstyleId: string, countryCode: string): Promise<Usual | undefined> {
  const res = await t.call('GET', `hairstyles/usual-prices?countryCode=${countryCode}`);
  expect(res.statusCode).toBe(200);
  return res.json().find((row: Usual) => row.hairstyleId === hairstyleId);
}

async function offer(hairstyleId: string, price: number, country: 'FR' | 'CA' | 'CM') {
  const { id } = await t.fixtures.hairdresser({ country });
  await t.fixtures.service(id, hairstyleId, price);
}

test('the usual price is the middle one of the country, salons included, rounded', async () => {
  const braids = await t.fixtures.hairstyle('Usual braids');
  await offer(braids, 5000, 'FR');
  await offer(braids, 90_000, 'FR');
  await offer(braids, 20_000, 'CA');
  const salon = await t.fixtures.salon();
  await t.fixtures.salonService(salon.id, braids, [], 6320);

  expect(await usual(braids, 'fr')).toEqual({
    hairstyleId: braids,
    price: { amount: 6500, currency: 'EUR' },
    durationMinutes: 90,
  });
  expect(await usual(braids, 'CA')).toMatchObject({ price: { amount: 20_000, currency: 'CAD' } });
});

test('a hairstyle nobody offers, or only for free, has no usual price', async () => {
  const twists = await t.fixtures.hairstyle('Usual twists');
  expect(await usual(twists, 'FR')).toBeUndefined();
  await offer(twists, 0, 'FR');
  expect(await usual(twists, 'FR')).toBeUndefined();
});

test('the prices of a closed salon, or of someone who left, do not count', async () => {
  const braids = await t.fixtures.hairstyle('Usual left');
  const gone = await t.fixtures.hairdresser({ country: 'FR' });
  await t.fixtures.service(gone.id, braids, 9000);
  const salon = await t.fixtures.salon();
  await t.fixtures.salonService(salon.id, braids, [], 9000);
  expect(await usual(braids, 'FR')).toMatchObject({ price: { amount: 9000 } });

  await t.sql`UPDATE users SET status = 'deleted' WHERE id = ${gone.id}`;
  await t.sql`UPDATE salons SET status = 'closed' WHERE id = ${salon.id}`;
  expect(await usual(braids, 'FR')).toBeUndefined();
});

test('someone who joined a salon no longer sets a price of their own', async () => {
  const braids = await t.fixtures.hairstyle('Usual joined');
  const { id } = await t.fixtures.hairdresser({ country: 'FR' });
  await t.fixtures.service(id, braids, 9000);
  const salon = await t.fixtures.salon();
  await t.fixtures.member(salon.id, id, 'pending');
  expect(await usual(braids, 'FR')).toBeDefined();
  await t.sql`UPDATE salon_members SET status = 'active' WHERE hairdresser_id = ${id}`;
  expect(await usual(braids, 'FR')).toBeUndefined();
});

test('an impossible price is left out, and the other hairstyles stay', async () => {
  const braids = await t.fixtures.hairstyle('Usual huge');
  await offer(braids, Number.MAX_SAFE_INTEGER, 'FR');
  expect(await usual(braids, 'FR')).toBeUndefined();
  await offer(braids, 5000, 'FR');
  expect(await usual(braids, 'FR')).toMatchObject({ price: { amount: 5000 } });
});

test('a hairstyle a professional made for themself is not shown', async () => {
  const own = await t.fixtures.hairstyle('Usual own', false);
  await offer(own, 5000, 'FR');
  expect(await usual(own, 'FR')).toBeUndefined();
});

test('the country is needed; one without professionals gives an empty list', async () => {
  expect((await t.call('GET', 'hairstyles/usual-prices')).statusCode).toBe(422);
  expect((await t.call('GET', 'hairstyles/usual-prices?countryCode=ZZ')).json()).toEqual([]);
});
