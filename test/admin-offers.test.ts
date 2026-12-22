import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
type As = NonNullable<Parameters<typeof t.call>[2]>;
let admin: As;
let root: As;
let client: As;
beforeAll(async () => {
  t = await startTestApp();
  admin = { userId: await t.fixtures.user('admin'), role: 'admin' };
  root = { userId: await t.fixtures.user('super_admin'), role: 'super_admin' };
  client = { userId: await t.fixtures.user('client', 'Cleo', 'One'), role: 'client' };
});
afterAll(() => t.stop());

const api = (method: Parameters<typeof t.call>[0], path: string, body?: object, as = admin) =>
  t.call(method, `admin/${path}`, as, body);
const EUR = (amount: number) => ({ amount, currency: 'EUR' });
const newCode = () => `T-${uuidv7()}`.toUpperCase();
const audited = async (entityId: string) =>
  (await api('GET', `audit?entityId=${entityId}`))
    .json()
    .items.map((i: { action: string }) => i.action)
    .toSorted();

async function use(promoCodeId: string) {
  const pro = await t.fixtures.hairdresser();
  const reservationId = await t.fixtures.booking({
    clientId: client.userId,
    hairdresserId: pro.id,
    hairstyleId: await t.fixtures.hairstyle('Offered braids'),
    placeId: pro.placeId,
  });
  await t.sql`INSERT INTO promo_code_redemptions (reservation_id, promo_code_id, amount)
    VALUES (${reservationId}, ${promoCodeId}, 450)`;
  return reservationId;
}

test('a promo code is created, works in small letters, changes and is deleted', async () => {
  const code = newCode();
  const body = { code: code.toLowerCase(), name: 'Spring', percentOff: 20, maxDiscount: EUR(500) };
  const res = await api('POST', 'promo-codes', body);
  expect(res.statusCode).toBe(201);
  const created = res.json();
  expect(created).toEqual({
    id: expect.any(String),
    code,
    name: 'Spring',
    discountType: 'percentage',
    percentOff: 20,
    amountOff: null,
    minAmount: null,
    maxDiscount: EUR(500),
    salon: null,
    maxUses: null,
    uses: 0,
    validFrom: expect.any(String),
    validUntil: null,
    active: true,
  });
  const check = async () => {
    const wanted = { promoCode: code.toLowerCase(), total: EUR(10_000) };
    return (await t.call('POST', 'promo-codes/validate', client, wanted)).json();
  };
  expect(await check()).toMatchObject({ discount: EUR(500), total: EUR(9500) });
  const change = { name: 'Off', amountOff: EUR(300), active: false };
  const changed = (await api('PUT', `promo-codes/${created.id}`, change)).json();
  expect(changed).toMatchObject({
    code,
    name: 'Off',
    discountType: 'fixed',
    percentOff: null,
    amountOff: EUR(300),
    maxDiscount: null,
    validFrom: created.validFrom,
    active: false,
  });
  expect((await check()).code).toBe('discount.invalid');
  // What was read can be sent back as it is.
  const again = await api('PUT', `promo-codes/${created.id}`, changed);
  expect(again.json()).toEqual(changed);
  expect((await api('POST', 'promo-codes', body)).json().code).toBe('promo_code.exists');
  expect((await api('DELETE', `promo-codes/${created.id}`)).statusCode).toBe(204);
  expect((await api('GET', `promo-codes/${created.id}`)).statusCode).toBe(404);
  expect(await audited(created.id)).toEqual([
    'promo_code.changed',
    'promo_code.changed',
    'promo_code.created',
    'promo_code.deleted',
  ]);
});

test('a used code shows who used it and cannot be deleted', async () => {
  const salon = await t.fixtures.salon({ name: 'Coded salon' });
  const body = { code: newCode(), name: 'Used', percentOff: 10, salonId: salon.id };
  const { id } = (await api('POST', 'promo-codes', body)).json();
  const reservationId = await use(id);
  const page = (await api('GET', `promo-codes?salonId=${salon.id}&active=true`)).json();
  expect(page).toMatchObject({
    total: 1,
    items: [{ id, uses: 1, minAmount: null, salon: { id: salon.id, name: 'Coded salon' } }],
  });
  expect((await api('GET', `promo-codes?search=${body.code}`)).json().total).toBe(1);
  expect((await api('GET', `promo-codes/${id}/uses`)).json()).toMatchObject({
    total: 1,
    items: [{ reservationId, client: { firstName: 'Cleo' }, discount: EUR(450) }],
  });
  expect((await api('DELETE', `promo-codes/${id}`)).json().code).toBe('promo_code.in_use');
});

test('a discount must make sense', async () => {
  const good = { code: newCode(), name: 'Bad', percentOff: 10 };
  const status = async (more: object) =>
    (await api('POST', 'promo-codes', { ...good, ...more })).statusCode;
  for (const bad of [
    { percentOff: null },
    { percentOff: 101 },
    { amountOff: EUR(100) },
    { maxDiscount: EUR(0) },
    { percentOff: null, amountOff: EUR(100), maxDiscount: EUR(50) },
    { minAmount: EUR(100), maxDiscount: { amount: 100, currency: 'CAD' } },
    { code: 'with space' },
    { maxUses: 0 },
    { validFrom: '2030-02-01T00:00:00Z', validUntil: '2030-01-01T00:00:00Z' },
    { validUntil: '2020-01-01T00:00:00Z' },
  ]) {
    expect(await status(bad)).toBe(422);
  }
  expect(await status({ salonId: uuidv7() })).toBe(404);
});

test('a reward is offered to clients until it is switched off', async () => {
  const body = { name: 'Big thanks', pointsCost: 90, validDays: 30, percentOff: 15 };
  const res = await api('POST', 'loyalty-rewards', body);
  expect(res.statusCode).toBe(201);
  const { id } = res.json();
  const offered = async () =>
    (await t.call('GET', 'me/loyalty', client))
      .json()
      .rewards.some((reward: { id: string }) => reward.id === id);
  expect(await offered()).toBe(true);
  const off = await api('PUT', `loyalty-rewards/${id}`, { ...body, active: false });
  expect(off.json()).toMatchObject({ ...body, active: false, discountType: 'percentage' });
  expect(await offered()).toBe(false);
  const all = (await api('GET', 'loyalty-rewards')).json();
  expect(all).toContainEqual(off.json());
  expect((await api('DELETE', `loyalty-rewards/${id}`)).statusCode).toBe(204);
  expect((await api('DELETE', `loyalty-rewards/${id}`)).statusCode).toBe(404);
  expect((await api('PUT', `loyalty-rewards/${id}`, body)).statusCode).toBe(404);
  expect((await api('POST', 'loyalty-rewards', { ...body, pointsCost: 0 })).statusCode).toBe(422);
  expect(await audited(id)).toHaveLength(3);
});

const noLimits = { monthlyReservations: null, services: null, photos: null, teamMembers: null };

test('a plan is offered with its limits, and stays while someone is on it', async () => {
  const code = `plan_${uuidv7().replaceAll('-', '')}`;
  const body = { code, price: EUR(1900), limits: { services: 20 } };
  const res = await api('POST', 'plans', body, root);
  expect(res.statusCode).toBe(201);
  const { id, ...plan } = res.json();
  expect(plan).toEqual({
    code,
    price: EUR(1900),
    limits: { ...noLimits, services: 20 },
    stripePriceId: null,
    active: true,
    subscribers: 0,
  });
  expect((await api('POST', 'plans', body, root)).json().code).toBe('plan.exists');
  const offered = async () =>
    (await t.get('subscriptions/plans')).json().find((one: { id: string }) => one.id === id);
  expect(await offered()).toMatchObject({ limits: { services: 20 } });
  const change = { price: EUR(2900), limits: { photos: 0 }, active: false };
  expect((await api('PUT', `plans/${id}`, change, root)).json()).toMatchObject({
    code,
    price: EUR(2900),
    limits: { ...noLimits, photos: 0 },
  });
  expect(await offered()).toBeUndefined();

  const { id: userId } = await t.fixtures.hairdresser();
  await t.sql`INSERT INTO billing_customers (user_id, stripe_customer_id) VALUES (${userId}, ${userId})`;
  await t.sql`INSERT INTO subscriptions (id, user_id, plan_id, stripe_subscription_id, status,
      current_period_start, current_period_end)
    VALUES (${uuidv7()}, ${userId}, ${id}, ${userId}, 'active', '2020-01-01', '2040-01-01')`;
  const listed = (await api('GET', 'plans')).json();
  expect(listed.find((one: { id: string }) => one.id === id)).toMatchObject({ subscribers: 1 });
  expect((await api('DELETE', `plans/${id}`, undefined, root)).json().code).toBe('plan.in_use');
  await t.sql`DELETE FROM subscriptions WHERE plan_id = ${id}`;
  expect((await api('DELETE', `plans/${id}`, undefined, root)).statusCode).toBe(204);
  expect((await api('PUT', `plans/${id}`, change, root)).statusCode).toBe(404);
});

test('the free plan stays free', async () => {
  // Without limits it changes nothing for the tests running next to this one.
  const free = { code: 'free', price: EUR(0), limits: {} };
  const paid = await api('POST', 'plans', { ...free, price: EUR(100) }, root);
  expect(paid.json().code).toBe('plan.free_is_fixed');
  // One free plan at a time: create-reservation.test.ts makes one too.
  await t.sql`SELECT pg_advisory_lock(hashtext('free plan'))`;
  try {
    const { id } = (await api('POST', 'plans', free, root)).json();
    const code = async (body: object) =>
      (await api('PUT', `plans/${id}`, { ...free, ...body }, root)).json().code;
    expect(await code({ price: EUR(100) })).toBe('plan.free_is_fixed');
    expect(await code({ active: false })).toBe('plan.free_is_fixed');
    expect(await code({})).toBe('free');
    const removed = await api('DELETE', `plans/${id}`, undefined, root);
    expect(removed.json().code).toBe('plan.free_is_fixed');
  } finally {
    await t.sql`DELETE FROM plans WHERE code = 'free'`;
    await t.sql`SELECT pg_advisory_unlock(hashtext('free plan'))`;
  }
});

test('only administrators, and only super administrators for plans', async () => {
  for (const path of ['promo-codes', 'loyalty-rewards', 'plans', `promo-codes/${uuidv7()}/uses`]) {
    expect((await api('GET', path, undefined, client)).statusCode).toBe(403);
    expect((await t.get(`admin/${path}`)).statusCode).toBe(401);
  }
  const plan = { code: 'gold', price: EUR(100), limits: {} };
  expect((await api('POST', 'plans', plan)).statusCode).toBe(403);
  expect((await api('PUT', `plans/${uuidv7()}`, plan)).statusCode).toBe(403);
  expect((await api('DELETE', `plans/${uuidv7()}`)).statusCode).toBe(403);
  expect((await api('POST', 'plans', { ...plan, code: 'Not OK' }, root)).statusCode).toBe(422);
  expect((await api('GET', `promo-codes/${uuidv7()}/uses`)).statusCode).toBe(404);
});
