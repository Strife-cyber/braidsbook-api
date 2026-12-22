import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { completeReservation } from '../src/booking/reservation-jobs.js';
import { JobService } from '../src/jobs/jobs.service.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
let pro: Awaited<ReturnType<typeof t.fixtures.hairdresser>>;

beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Loyal braids');
  pro = await t.fixtures.hairdresser();
});
afterAll(() => t.stop());

const newClient = async () =>
  ({ userId: await t.fixtures.user('client'), role: 'client' }) as const;
type Client = Awaited<ReturnType<typeof newClient>>;
const give = (client: Client, points: number) => t.sql`INSERT INTO loyalty_point_entries
  (id, client_id, points, reason) VALUES (${uuidv7()}, ${client.userId}, ${points}, 'booking')`;
const pointsOf = async (client: Client) =>
  (await t.call('GET', 'me/loyalty', client)).json().points;
const redeem = (client: Client, id: string) =>
  t.call('POST', `me/loyalty/rewards/${id}/redeem`, client);

async function reward(
  cost: number,
  type = 'percentage',
  value = 10,
  active = true,
  currency = 'EUR',
) {
  const id = uuidv7();
  await t.sql`INSERT INTO loyalty_rewards
    (id, name, points_cost, discount_type, discount_value, min_amount, max_discount, currency_code, valid_days, active)
    VALUES (${id}, 'Thank you', ${cost}, ${type}, ${value}, 1000, 2500, ${currency}, 30, ${active})`;
  return id;
}
let day = 0;
const accepted = (client: Client) =>
  t.fixtures.booking({
    clientId: client.userId,
    hairdresserId: pro.id,
    hairstyleId: braids,
    placeId: pro.placeId,
    status: 'accepted',
    startsAt: `2025-04-${String(++day).padStart(2, '0')}T08:00:00Z`,
  });

test('a completed booking and its review give points once', async () => {
  const client = await newClient();
  expect(await pointsOf(client)).toBe(0);
  const byHand = await accepted(client);
  const complete = () =>
    t.call('POST', `reservations/${byHand}/complete`, { userId: pro.id, role: 'hairdresser' });
  expect((await complete()).statusCode).toBe(200);
  expect((await complete()).statusCode).toBe(409);
  expect(await pointsOf(client)).toBe(10);

  const byItself = await accepted(client);
  const jobs = t.app.get(JobService);
  await jobs.run(completeReservation, { reservationId: byItself });
  await jobs.run(completeReservation, { reservationId: byItself });
  expect(await pointsOf(client)).toBe(20);

  await t.call('PUT', `reservations/${byHand}/review`, client, { rating: 4 });
  await t.call('PUT', `reservations/${byHand}/review`, client, { rating: 5 });
  expect(await pointsOf(client)).toBe(25);
});

test('points buy a coupon that works for a booking', async () => {
  const client = await newClient();
  await give(client, 150);
  const id = await reward(100);
  const res = await redeem(client, id);
  expect(res.statusCode).toBe(201);
  const coupon = res.json();
  expect(coupon).toMatchObject({
    discountType: 'percentage',
    percentOff: 10,
    amountOff: null,
    minAmount: { amount: 1000, currency: 'EUR' },
    maxDiscount: { amount: 2500, currency: 'EUR' },
  });
  const days = (Date.parse(coupon.validUntil) - Date.parse(coupon.validFrom)) / 86_400_000;
  expect(days).toBe(30);
  expect(await pointsOf(client)).toBe(50);
  expect((await redeem(client, id)).json().code).toBe('loyalty.not_enough_points');
  const list = async () => (await t.call('GET', 'me/coupons', client)).json();
  expect(await list()).toMatchObject({ total: 1, items: [{ id: coupon.id }] });

  const worker = await t.fixtures.hairdresser();
  await t.fixtures.service(worker.id, braids);
  const booked = await t.call('POST', 'reservations', client, {
    hairstyleId: braids,
    hairdresserId: worker.id,
    startsAt: '2030-01-07T08:00:00Z',
    mode: 'pro_place',
    couponCode: coupon.code,
  });
  expect(booked.json()).toMatchObject({ discount: { amount: 450 }, total: { amount: 4050 } });
  expect(await list()).toMatchObject({ total: 0, items: [] });
});

test('two taps at once spend the points once', async () => {
  const client = await newClient();
  await give(client, 100);
  const id = await reward(100);
  const sent = await Promise.all([redeem(client, id), redeem(client, id)]);
  expect(sent.map((res) => res.statusCode).toSorted()).toEqual([201, 409]);
  expect(await pointsOf(client)).toBe(0);
});

test('only usable coupons are listed, first to expire first', async () => {
  const client = await newClient();
  const add = async (owner: Client, from: string, until: string) => {
    const id = uuidv7();
    await t.sql`INSERT INTO coupons (id, code, client_id, discount_type, discount_value, currency_code, valid_from, valid_until)
      VALUES (${id}, ${id}, ${owner.userId}, 'fixed', 500, 'EUR', ${from}, ${until})`;
    return id;
  };
  const later = await add(client, '2020-01-01', '2041-01-01');
  const sooner = await add(client, '2020-01-01', '2040-01-01');
  await add(client, '2020-01-01', '2021-01-01');
  await add(client, '2039-01-01', '2040-01-01');
  await add(await newClient(), '2020-01-01', '2040-01-01');
  const page = (await t.call('GET', 'me/coupons', client)).json();
  expect(page.items.map((item: { id: string }) => item.id)).toEqual([sooner, later]);
  expect(page.items[0]).toMatchObject({ percentOff: null, amountOff: { amount: 500 } });
  const first = (await t.call('GET', 'me/coupons?limit=1', client)).json();
  expect(first).toMatchObject({ total: 2, hasNext: true });
});

test('rewards that are off cannot be bought, and only clients have points', async () => {
  const client = await newClient();
  await give(client, 1000);
  const off = await reward(10, 'fixed', 500, false);
  expect((await redeem(client, off)).statusCode).toBe(404);
  expect((await redeem(client, 'nope')).statusCode).toBe(422);
  const abroad = await reward(10, 'fixed', 500, true, 'CAD');
  expect((await redeem(client, abroad)).statusCode).toBe(404);
  const listed = (await t.call('GET', 'me/loyalty', client)).json().rewards;
  expect(listed.map((item: { id: string }) => item.id)).not.toContain(off);
  expect(listed.map((item: { id: string }) => item.id)).not.toContain(abroad);
  const hairdresser = { userId: pro.id, role: 'hairdresser' } as const;
  for (const url of ['me/loyalty', 'me/coupons']) {
    expect((await t.call('GET', url, hairdresser)).statusCode).toBe(403);
    expect((await t.call('GET', url)).statusCode).toBe(401);
  }
});
