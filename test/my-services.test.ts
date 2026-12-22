import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;

beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Offered braids');
});
afterAll(() => t.stop());

const EUR = (amount: number) => ({ amount, currency: 'EUR' });
const professional = async () => {
  const pro = await t.fixtures.hairdresser();
  const as = { userId: pro.id, role: 'hairdresser' } as const;
  return {
    ...pro,
    as,
    add: (body: object) => t.call('POST', 'me/services', as, body),
    list: async () => (await t.call('GET', 'me/services', as)).json(),
  };
};
const official = () => ({ hairstyleId: braids, price: EUR(5000), durationMinutes: 120 });
const own = (name = 'My twist') => ({ hairstyle: { name }, price: EUR(3000), durationMinutes: 60 });

test('add a catalogue hairstyle, change it, remove it', async () => {
  const pro = await professional();
  const created = await pro.add(official());
  expect(created.statusCode).toBe(201);
  const service = created.json();
  expect(service).toMatchObject({ name: 'Offered braids', isOfficial: true, price: EUR(5000) });
  expect((await pro.add(official())).json().code).toBe('service.already_offered');
  const shown = (await t.get(`hairdressers/${pro.id}`)).json().services;
  expect(shown).toMatchObject([{ id: service.id, price: EUR(5000) }]);

  const terms = { price: EUR(6000), durationMinutes: 90 };
  const url = `me/services/${service.id}`;
  expect((await t.call('PUT', url, pro.as, terms)).json()).toMatchObject(terms);
  const renamed = await t.call('PUT', url, pro.as, { ...terms, hairstyle: { name: 'Mine now' } });
  expect(renamed.json().code).toBe('service.official_hairstyle');

  expect((await t.call('DELETE', url, pro.as)).statusCode).toBe(204);
  expect(await pro.list()).toEqual([]);
  expect(await t.sql`SELECT 1 FROM hairstyles WHERE id = ${braids}`).toHaveLength(1);
});

test('their own hairstyle can be renamed, and goes with the service unless it was booked', async () => {
  const pro = await professional();
  const service = (await pro.add(own())).json();
  expect(service).toMatchObject({ name: 'My twist', isOfficial: false, type: 'other' });
  expect((await pro.add(own('MY TWIST'))).json().code).toBe('service.already_offered');
  const renamed = await t.call('PUT', `me/services/${service.id}`, pro.as, own('Big twist'));
  expect(renamed.json().name).toBe('Big twist');
  const booked = (await pro.add(own('Booked twist'))).json();
  await t.fixtures.booking({
    clientId: await t.fixtures.user('client'),
    hairdresserId: pro.id,
    hairstyleId: booked.hairstyleId,
    placeId: pro.placeId,
  });
  for (const { id } of [service, booked]) await t.call('DELETE', `me/services/${id}`, pro.as);
  const left = await t.sql`SELECT id FROM hairstyles WHERE created_by = ${pro.id}`;
  expect(left.map((row) => row.id)).toEqual([booked.hairstyleId]);
});

test('salon staff cannot add services of their own', async () => {
  const pro = await professional();
  await t.fixtures.member((await t.fixtures.salon()).id, pro.id);
  expect((await pro.add(official())).json().code).toBe('service.managed_by_salon');
});

test('the plan limits how many services there are, even when added at once', async () => {
  const pro = await professional();
  const plan = uuidv7();
  await t.sql`INSERT INTO plans (id, code, price, currency) VALUES (${plan}, ${plan}, 900, 'EUR')`;
  await t.sql`INSERT INTO plan_limits (plan_id, resource, max_amount) VALUES (${plan}, 'services', 1)`;
  await t.sql`INSERT INTO billing_customers (user_id, stripe_customer_id) VALUES (${pro.id}, ${pro.id})`;
  await t.sql`INSERT INTO subscriptions (id, user_id, plan_id, stripe_subscription_id, status,
      current_period_start, current_period_end)
    VALUES (${uuidv7()}, ${pro.id}, ${plan}, ${pro.id}, 'active', '2020-01-01', '2040-01-01')`;
  const sent = await Promise.all([pro.add(official()), pro.add(own())]);
  expect(sent.map((res) => res.statusCode).toSorted()).toEqual([201, 403]);
  expect(sent.find((res) => res.statusCode === 403)?.json().code).toBe('plan.limit_reached');
});

test('wrong input, someone else’s service and other roles are refused', async () => {
  const [pro, other] = [await professional(), await professional()];
  const both = { ...own(), hairstyleId: braids };
  const neither = { price: EUR(1), durationMinutes: 30 };
  for (const body of [both, neither, { ...official(), durationMinutes: 0 }]) {
    expect((await pro.add(body)).statusCode).toBe(422);
  }
  const dollars = { ...official(), price: { amount: 5000, currency: 'CAD' } };
  expect((await pro.add(dollars)).json().code).toBe('registration.currency_mismatch');
  const { id, hairstyleId } = (await other.add(own())).json();
  const stolen = { ...official(), hairstyleId };
  expect((await pro.add(stolen)).json().code).toBe('registration.unknown_hairstyle');
  const terms = { price: EUR(1), durationMinutes: 30 };
  expect((await t.call('PUT', `me/services/${id}`, pro.as, terms)).statusCode).toBe(404);
  expect((await t.call('DELETE', `me/services/${id}`, pro.as)).statusCode).toBe(404);
  const client = { userId: await t.fixtures.user('client'), role: 'client' } as const;
  expect((await t.call('GET', 'me/services', client)).statusCode).toBe(403);
  expect((await t.call('GET', 'me/services')).statusCode).toBe(401);
});
