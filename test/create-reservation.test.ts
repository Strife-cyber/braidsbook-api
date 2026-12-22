import 'reflect-metadata';
import { sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { DB, type Db } from '../src/db/db.module.js';
import { planLimits, plans } from '../src/db/schema/index.js';
import { BookingQuotaService } from '../src/subscriptions/booking-quota.service.js';
import { startTestApp } from './support/fixtures.js';

// The fixture calendar: Monday 9-12 and 13-18, Tuesday 9-12, in Paris (UTC+1 in January).
const MONDAY_9 = '2030-01-07T08:00:00.000Z';
const MONDAY_13 = '2030-01-07T12:00:00.000Z';
let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;

const client = async () => ({ userId: await t.fixtures.user('client'), role: 'client' }) as const;
type Client = Awaited<ReturnType<typeof client>>;
const independent = async (input: Parameters<typeof t.fixtures.hairdresser>[0] = {}) => {
  const pro = await t.fixtures.hairdresser(input);
  await t.fixtures.service(pro.id, braids);
  return pro;
};
const book = (as: Client, body: object) =>
  t.call('POST', 'reservations', as, {
    hairstyleId: braids,
    startsAt: MONDAY_9,
    mode: 'pro_place',
    ...body,
  });
const code = async (as: Client, body: object) => (await book(as, body)).json().code;

beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Booked braids');
});
afterAll(() => t.stop());

test('a client books a hairdresser: price and duration come from the service', async () => {
  const me = await client();
  const pro = await independent();
  const res = await book(me, { hairdresserId: pro.id, price: 1 });
  expect(res.statusCode).toBe(201);
  const eur = (amount: number) => ({ amount, currency: 'EUR' });
  expect(res.json()).toMatchObject({
    status: 'pending',
    startsAt: MONDAY_9,
    durationMinutes: 90,
    mode: 'pro_place',
    place: { id: pro.placeId, timezone: 'Europe/Paris' },
    hairstyle: { id: braids, name: 'Booked braids', images: [] },
    price: eur(4500),
    travelFee: eur(0),
    discount: eur(0),
    total: eur(4500),
    client: { id: me.userId },
    hairdresser: { id: pro.id },
    salon: null,
    proposal: null,
    cancellation: null,
    isReviewed: false,
  });
  const { id, conversationId } = res.json();
  const people = await t.sql`SELECT user_id FROM conversation_participants
    WHERE conversation_id = ${conversationId}`;
  expect(people.map((row) => row.user_id).toSorted()).toEqual([me.userId, pro.id].toSorted());
  expect(await t.sql`SELECT user_id, kind FROM notifications WHERE reservation_id = ${id}`).toEqual(
    [{ user_id: pro.id, kind: 'appointment_requested' }],
  );
});

test('ten clients asking for the same time: one gets it', async () => {
  const pro = await independent();
  const people = await Promise.all(Array.from({ length: 10 }, client));
  const answers = await Promise.all(people.map((as) => book(as, { hairdresserId: pro.id })));
  const statuses = answers.map((res) => res.statusCode).toSorted();
  expect(statuses).toEqual([201, ...Array(9).fill(409)]);
  const refused = answers.find((res) => res.statusCode === 409);
  expect(refused?.json().code).toBe('reservation.overlap');
});

test('refuses times outside working hours and in the past', async () => {
  const me = await client();
  const { id: hairdresserId } = await independent();
  const at = (startsAt: string) => code(me, { hairdresserId, startsAt });
  // 11:00 for 90 minutes runs into the lunch break.
  expect(await at('2030-01-07T10:00:00Z')).toBe('reservation.time_unavailable');
  expect(await at('2030-01-09T09:00:00Z')).toBe('reservation.time_unavailable');
  expect(await at('2020-01-06T08:00:00Z')).toBe('reservation.time_unavailable');
  // The same instant written with an offset is accepted.
  expect(
    (await book(me, { hairdresserId, startsAt: '2030-01-07T09:00:00+01:00' })).statusCode,
  ).toBe(201);
});

test('a home visit goes to the saved home and adds the travel fee', async () => {
  const me = await client();
  const pro = await independent({ mode: 'client_home' });
  const visit = { hairdresserId: pro.id, mode: 'client_home' };
  expect(await code(me, { hairdresserId: pro.id })).toBe('reservation.mode_unavailable');
  expect(await code(me, visit)).toBe('reservation.home_required');
  const home = { label: 'Home', latitude: 48.8, longitude: 2.3, countryCode: 'FR' };
  await t.call('PUT', 'me/home', me, { ...home, countryCode: 'CM' });
  expect(await code(me, visit)).toBe('reservation.home_too_far');
  await t.call('PUT', 'me/home', me, home);
  const res = await book(me, visit);
  expect(res.json()).toMatchObject({
    place: { label: 'Home' },
    travelFee: { amount: 500 },
    total: { amount: 5000 },
  });
});

test('a salon gives the booking to whoever is free with the fewest bookings that day', async () => {
  const salon = await t.fixtures.salon();
  const team = [await t.fixtures.hairdresser(), await t.fixtures.hairdresser()];
  for (const person of team) await t.fixtures.member(salon.id, person.id);
  await t.fixtures.salonService(
    salon.id,
    braids,
    team.map((person) => person.id),
  );
  const atSalon = async (startsAt: string) =>
    (await book(await client(), { salonId: salon.id, startsAt })).json();

  const first = await atSalon(MONDAY_9);
  expect(first).toMatchObject({
    salon: { id: salon.id },
    place: { id: salon.placeId },
    durationMinutes: 150,
    price: { amount: 6500 },
  });
  const second = await atSalon(MONDAY_13);
  expect(second.hairdresser.id).not.toBe(first.hairdresser.id);
  expect((await atSalon(MONDAY_9)).hairdresser.id).toBe(second.hairdresser.id);
  expect((await atSalon(MONDAY_9)).code).toBe('reservation.time_unavailable');
  const chosen = { salonId: salon.id, hairdresserId: first.hairdresser.id, startsAt: MONDAY_13 };
  expect((await book(await client(), chosen)).statusCode).toBe(201);
});

test('a plan with a monthly limit stops there, an unlimited one does not', async () => {
  const [small, unlimited] = [uuidv7(), uuidv7()];
  for (const id of [small, unlimited]) {
    await t.sql`INSERT INTO plans (id, code, price, currency) VALUES (${id}, ${id}, 1000, 'EUR')`;
  }
  await t.sql`INSERT INTO plan_limits VALUES (${small}, 'monthly_reservations', 1)`;
  const me = await client();
  const { id: hairdresserId } = await independent();
  await t.sql`INSERT INTO billing_customers VALUES (${hairdresserId}, ${uuidv7()})`;
  await t.sql`INSERT INTO subscriptions (id, user_id, plan_id, stripe_subscription_id, status,
      current_period_start, current_period_end)
    VALUES (${uuidv7()}, ${hairdresserId}, ${small}, ${uuidv7()}, 'active', '2026-01-01', '2040-01-01')`;

  expect((await book(me, { hairdresserId })).statusCode).toBe(201);
  const afternoon = { hairdresserId, startsAt: MONDAY_13 };
  expect(await code(me, afternoon)).toBe('reservation.hairdresser_full');
  const range = `hairstyleId=${braids}&from=2030-01-08&to=2030-02-04`;
  const { days } = (await t.get(`hairdressers/${hairdresserId}/availability?${range}`)).json();
  expect(days.map((day: { date: string }) => day.date)).toEqual(['2030-02-04']);
  const february = { hairdresserId, startsAt: '2030-02-04T08:00:00Z' };
  expect((await book(me, february)).statusCode).toBe(201);

  await t.sql`UPDATE subscriptions SET plan_id = ${unlimited} WHERE user_id = ${hairdresserId}`;
  expect((await book(me, afternoon)).statusCode).toBe(201);
});

test('without a subscription the limit of the free plan applies', async () => {
  const me = await client();
  const { id } = await independent();
  await book(me, { hairdresserId: id });
  const people = [{ hairdresserId: id, planOwnerId: id }];
  const quota = t.app.get(BookingQuotaService);
  const db = t.app.get<Db>(DB);
  expect((await quota.fullMonths(db, people)).get(id)).toBeUndefined();
  // Rolled back: other test files must not meet a free plan with a limit.
  const undo = new Error('undo');
  const full = { months: new Set<string>() };
  await db
    .transaction(async (tx) => {
      const plan = uuidv7();
      // One free plan at a time: admin-offers.test.ts makes one too.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('free plan'))`);
      await tx.insert(plans).values({ id: plan, code: 'free', price: 0, currency: 'EUR' });
      await tx
        .insert(planLimits)
        .values({ planId: plan, resource: 'monthly_reservations', maxAmount: 1 });
      full.months = (await quota.fullMonths(tx, people)).get(id) ?? full.months;
      throw undo;
    })
    .catch((error: unknown) => {
      if (error !== undo) throw error;
    });
  expect([...full.months]).toEqual(['2030-01']);
});

test('refuses bad bodies, unknown people and other roles', async () => {
  const me = await client();
  const pro = await independent();
  expect(await code(me, {})).toBe('common.validation_failed');
  const both = { hairdresserId: pro.id, couponCode: 'A', promoCode: 'B' };
  expect(await code(me, both)).toBe('common.validation_failed');
  expect(await code(me, { hairdresserId: pro.id, startsAt: 'monday' })).toBe(
    'common.validation_failed',
  );
  expect(await code(me, { hairdresserId: uuidv7() })).toBe('common.not_found');
  expect(await code(me, { hairdresserId: pro.id, hairstyleId: uuidv7() })).toBe('common.not_found');
  expect((await t.call('POST', 'reservations')).statusCode).toBe(401);
  const other = { userId: pro.id, role: 'hairdresser' } as const;
  expect((await t.call('POST', 'reservations', other, {})).statusCode).toBe(403);
});
