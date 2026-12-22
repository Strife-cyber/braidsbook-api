import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { Clock } from '../src/common/clock/clock.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Planned braids');
});
afterAll(() => t.stop());

const EUR = (amount: number) => ({ amount, currency: 'EUR' });
type As = NonNullable<Parameters<typeof t.call>[2]>;

async function plan(price: number, limits: Record<string, number>, active = true) {
  const id = uuidv7();
  await t.sql`INSERT INTO plans (id, code, price, currency, active)
    VALUES (${id}, ${id}, ${price}, 'EUR', ${active})`;
  for (const [resource, max] of Object.entries(limits)) {
    await t.sql`INSERT INTO plan_limits (plan_id, resource, max_amount)
      VALUES (${id}, ${resource}, ${max})`;
  }
  return id;
}
async function subscribe(userId: string, planId: string) {
  await t.sql`INSERT INTO billing_customers (user_id, stripe_customer_id) VALUES (${userId}, ${userId})`;
  await t.sql`INSERT INTO subscriptions (id, user_id, plan_id, stripe_subscription_id, status,
      current_period_start, current_period_end)
    VALUES (${uuidv7()}, ${userId}, ${planId}, ${userId}, 'active', '2020-01-01', '2040-01-01')`;
}
const limitsOf = (as: As) => t.call('GET', 'subscriptions/plan-limits', as);

test('plans on offer are public, cheapest first, with their limits', async () => {
  const [big, small, old] = [
    await plan(4900, {}),
    await plan(900, { services: 20, photos: 50 }),
    await plan(100, {}, false),
  ];
  const plans = (await t.get('subscriptions/plans')).json();
  const ids = plans.map((one: { id: string }) => one.id);
  expect(ids.indexOf(small)).toBeLessThan(ids.indexOf(big));
  expect(ids).not.toContain(old);
  expect(plans.find((one: { id: string }) => one.id === small)).toEqual({
    id: small,
    code: small,
    price: EUR(900),
    limits: { monthlyReservations: null, services: 20, photos: 50, teamMembers: null },
  });
});

test('a hairdresser sees what is used, this month in their timezone', async () => {
  const pro = await t.fixtures.hairdresser();
  const as: As = { userId: pro.id, role: 'hairdresser' };
  await t.fixtures.service(pro.id, braids);
  const clientId = await t.fixtures.user('client');
  const book = (startsAt: string, status = 'completed') =>
    t.fixtures.booking({
      clientId,
      hairdresserId: pro.id,
      hairstyleId: braids,
      placeId: pro.placeId,
      startsAt,
      status,
    });
  // 30 April 22:30 UTC is already May in Paris; 31 May 22:30 UTC is June.
  await book('2029-04-30T22:30:00Z');
  await book('2029-05-31T22:30:00Z');
  await book('2029-05-10T08:00:00Z', 'cancelled');
  const clock = t.app.get(Clock);
  const real = clock.now;
  clock.now = () => new Date('2029-05-15T12:00:00Z');
  try {
    const free = (await limitsOf(as)).json();
    expect(free).toMatchObject({ plan: 'free', isPaid: false });
    expect(free.limits.services.used).toBe(1);
    const id = await plan(900, { monthly_reservations: 10, services: 1 });
    await subscribe(pro.id, id);
    expect((await limitsOf(as)).json()).toEqual({
      plan: id,
      isPaid: true,
      limits: {
        monthlyReservations: {
          used: 1,
          max: 10,
          remaining: 9,
          resetsAt: '2029-05-31T22:00:00.000Z',
        },
        services: { used: 1, max: 1, remaining: 0 },
        photos: { used: 0, max: null, remaining: null },
        teamMembers: null,
      },
    });
  } finally {
    clock.now = real;
  }
});

test('a salon owner sees their salon, and the team is on the plan of the salon', async () => {
  const salon = await t.fixtures.salon();
  const pro = await t.fixtures.hairdresser();
  await t.fixtures.member(salon.id, pro.id);
  await t.fixtures.member(salon.id, (await t.fixtures.hairdresser()).id, 'pending');
  await t.fixtures.salonService(salon.id, braids);
  const id = await plan(4900, { team_members: 1, photos: 30 });
  await subscribe(salon.ownerId, id);
  const res = await limitsOf({ userId: salon.ownerId, role: 'salon_owner' });
  expect(res.json()).toEqual({
    plan: id,
    isPaid: true,
    limits: {
      monthlyReservations: null,
      services: { used: 1, max: null, remaining: null },
      photos: { used: 0, max: 30, remaining: 30 },
      teamMembers: { used: 1, max: 1, remaining: 0 },
    },
  });
  const staff = (await limitsOf({ userId: pro.id, role: 'hairdresser' })).json();
  expect(staff).toMatchObject({ plan: id, isPaid: true, limits: { photos: { max: 30 } } });
  const client: As = { userId: await t.fixtures.user('client'), role: 'client' };
  expect((await limitsOf(client)).statusCode).toBe(403);
});

test('a promo code is checked without being used', async () => {
  const salon = await t.fixtures.salon();
  const code = `P-${uuidv7()}`;
  await t.sql`INSERT INTO promo_codes (id, code, name, discount_type, discount_value, min_amount,
      currency_code, max_uses, salon_id, valid_from)
    VALUES (${uuidv7()}, ${code}, 'Promo', 'fixed', 1000, 2000, 'EUR', 1, ${salon.id}, '2020-01-01')`;
  const client: As = { userId: await t.fixtures.user('client'), role: 'client' };
  const check = (body: object, as = client) =>
    t.call('POST', 'promo-codes/validate', as, {
      promoCode: code,
      total: EUR(4500),
      salonId: salon.id,
      ...body,
    });
  for (const _ of [1, 2]) {
    const res = await check({});
    expect([res.statusCode, res.json()]).toEqual([200, { discount: EUR(1000), total: EUR(3500) }]);
  }
  expect((await check({ total: EUR(1999) })).json().code).toBe('discount.minimum_not_reached');
  expect((await check({ total: { amount: 4500, currency: 'CAD' } })).json().code).toBe(
    'discount.wrong_currency',
  );
  expect((await check({ salonId: undefined })).json().code).toBe('discount.invalid');
  expect((await check({ promoCode: 'NOPE' })).json().code).toBe('discount.invalid');
  expect((await check({ total: EUR(-1) })).statusCode).toBe(422);
  const owner: As = { userId: salon.ownerId, role: 'salon_owner' };
  expect((await check({}, owner)).statusCode).toBe(403);
});
