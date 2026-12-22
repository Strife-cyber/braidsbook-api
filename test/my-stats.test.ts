import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { periodAround, trendPercent } from '../src/booking/stats/stats-period.js';
import { Clock } from '../src/common/clock/clock.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;

beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Counted braids');
});
afterAll(() => t.stop());

test('periods: weeks start on Monday, months and years on the first', () => {
  expect(periodAround('week', '2026-03-01')).toEqual({
    previousFrom: '2026-02-16',
    from: '2026-02-23',
    to: '2026-03-01',
    next: '2026-03-02',
  });
  expect(periodAround('month', '2026-01-31')).toMatchObject({
    previousFrom: '2025-12-01',
    from: '2026-01-01',
    to: '2026-01-31',
  });
  expect(periodAround('year', '2028-02-29')).toMatchObject({
    previousFrom: '2027-01-01',
    from: '2028-01-01',
    to: '2028-12-31',
  });
  expect([trendPercent(150, 100), trendPercent(50, 0)]).toEqual([50, null]);
});

async function subscribed(price = 900) {
  const pro = await t.fixtures.hairdresser();
  const plan = uuidv7();
  await t.sql`INSERT INTO plans (id, code, price, currency) VALUES (${plan}, ${plan}, ${price}, 'EUR')`;
  await t.sql`INSERT INTO billing_customers (user_id, stripe_customer_id) VALUES (${pro.id}, ${pro.id})`;
  await t.sql`INSERT INTO subscriptions (id, user_id, plan_id, stripe_subscription_id, status,
      current_period_start, current_period_end)
    VALUES (${uuidv7()}, ${pro.id}, ${plan}, ${pro.id}, 'active', '2020-01-01', '2040-01-01')`;
  return pro;
}
const read = (id: string, period = '') =>
  t.call('GET', `me/stats${period && `?period=${period}`}`, { userId: id, role: 'hairdresser' });

test('a month of work, counted in the timezone of the place', async () => {
  const pro = await subscribed();
  const [loyal, fresh] = [
    await t.fixtures.user('client', 'Loyal', 'One'),
    await t.fixtures.user('client', 'Fresh', 'Two'),
  ];
  const add = (clientId: string, startsAt: string, status = 'completed', rating?: number) =>
    t.fixtures.booking({
      clientId,
      hairdresserId: pro.id,
      hairstyleId: braids,
      placeId: pro.placeId,
      startsAt,
      status,
      ...(rating && { rating, reviewedAt: '2029-05-10' }),
    });
  await add(loyal, '2029-04-10T08:00:00Z');
  // 30 April 22:30 UTC is already 1 May in Paris.
  const first = await add(loyal, '2029-04-30T22:30:00Z', 'completed', 4);
  await add(fresh, '2029-05-10T08:00:00Z', 'accepted');
  await add(fresh, '2029-05-11T08:00:00Z', 'cancelled');
  const next = await add(fresh, '2029-05-20T08:00:00Z', 'accepted');
  const code = uuidv7();
  await t.sql`INSERT INTO coupons (id, code, client_id, discount_type, discount_value, valid_from, valid_until)
    VALUES (${code}, ${code}, ${loyal}, 'percentage', 10, '2020-01-01', '2040-01-01')`;
  await t.sql`INSERT INTO coupon_redemptions VALUES (${code}, ${first}, 450)`;

  const clock = t.app.get(Clock);
  const real = clock.now;
  clock.now = () => new Date('2029-05-15T12:00:00Z');
  try {
    const res = await read(pro.id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      period: { type: 'month', from: '2029-05-01', to: '2029-05-31' },
      revenue: {
        total: { amount: 8550, currency: 'EUR' },
        previous: { amount: 4500, currency: 'EUR' },
        trendPercent: 90,
      },
      reservations: {
        total: 4,
        byStatus: expect.objectContaining({ completed: 1, accepted: 2, cancelled: 1, pending: 0 }),
      },
      clients: { total: 2, recurring: 1, new: 1 },
      rating: { average: 4, count: 1 },
      topServices: [
        {
          hairstyleId: braids,
          name: 'Counted braids',
          count: 2,
          revenue: { amount: 8550, currency: 'EUR' },
        },
      ],
      upcoming: [
        {
          reservationId: next,
          startsAt: '2029-05-20T08:00:00.000Z',
          clientName: 'Fresh Two',
          hairstyleName: 'Counted braids',
        },
      ],
    });
    const year = (await read(pro.id, 'year')).json();
    expect(year.revenue).toMatchObject({ total: { amount: 13050 }, trendPercent: null });
  } finally {
    clock.now = real;
  }
});

test('someone with no bookings gets zeros', async () => {
  const pro = await subscribed();
  expect((await read(pro.id, 'week')).json()).toMatchObject({
    revenue: { total: { amount: 0 }, trendPercent: null },
    reservations: { total: 0 },
    clients: { total: 0, recurring: 0, new: 0 },
    rating: { average: null, count: 0 },
    topServices: [],
    upcoming: [],
  });
});

test('paid plans only, hairdressers only', async () => {
  const unpaid = await t.fixtures.hairdresser();
  const free = await subscribed(0);
  for (const { id } of [unpaid, free]) {
    const res = await read(id);
    expect([res.statusCode, res.json().code]).toEqual([403, 'plan.upgrade_required']);
  }
  expect((await read(unpaid.id, 'decade')).statusCode).toBe(422);
  const client = { userId: await t.fixtures.user('client'), role: 'client' } as const;
  expect((await t.call('GET', 'me/stats', client)).json().code).toBe('auth.forbidden');
  expect((await t.call('GET', 'me/stats')).statusCode).toBe(401);
});
