import 'reflect-metadata';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { PenaltyService } from '../src/booking/penalty.service.js';
import { completeReservation, expireReservation } from '../src/booking/reservation-jobs.js';
import { JobService } from '../src/jobs/jobs.service.js';
import { startTestApp } from './support/fixtures.js';

// The fixture calendar: Monday 9-12 and 13-18, Tuesday 9-12, in Paris (UTC+1 in January).
const MONDAY_9 = '2030-01-07T08:00:00.000Z';
const TUESDAY_9 = '2030-01-08T08:00:00.000Z';
let t: Awaited<ReturnType<typeof startTestApp>>;
let jobs: JobService;
let braids: string;
let clientId: string;

beforeAll(async () => {
  t = await startTestApp();
  jobs = t.app.get(JobService);
  braids = await t.fixtures.hairstyle('Lifecycle braids');
  clientId = await t.fixtures.user('client');
});
afterAll(() => t.stop());

const professional = async () => {
  const pro = await t.fixtures.hairdresser();
  await t.fixtures.service(pro.id, braids);
  return pro;
};
type Pro = Awaited<ReturnType<typeof professional>>;
const booking = (pro: Pro, status: string, startsAt: string) =>
  t.fixtures.booking({
    clientId,
    hairdresserId: pro.id,
    hairstyleId: braids,
    placeId: pro.placeId,
    status,
    startsAt,
  });
const statusOf = async (id: string) =>
  (await t.sql`SELECT status FROM reservations WHERE id = ${id}`)[0]?.status;
const kinds = async (id: string) =>
  (await t.sql`SELECT kind FROM notifications WHERE reservation_id = ${id} ORDER BY id`).map(
    (row) => row.kind,
  );
const planned = async (id: string) =>
  (
    await t.sql`SELECT name, start_after FROM pgboss.job
      WHERE data->>'reservationId' = ${id} AND name LIKE 'reservation.%' ORDER BY start_after, name`
  ).map((row) => [row.name, row.start_after.toISOString()]);

test('booking, accepting and moving an appointment plan the right jobs', async () => {
  const pro = await professional();
  const client = { userId: clientId, role: 'client' } as const;
  const hairdresser = { userId: pro.id, role: 'hairdresser' } as const;
  const body = { hairstyleId: braids, hairdresserId: pro.id, mode: 'pro_place' };
  const created = await t.call('POST', 'reservations', client, { ...body, startsAt: MONDAY_9 });
  const { id } = created.json();
  expect(await planned(id)).toEqual([['reservation.expire', MONDAY_9]]);

  await t.call('POST', `reservations/${id}/accept`, hairdresser);
  const move = { startsAt: TUESDAY_9, reason: 'Late' };
  await t.call('POST', `reservations/${id}/reschedule-proposal`, hairdresser, move);
  await t.call('POST', `reservations/${id}/reschedule-proposal/accept`, client);
  expect(await planned(id)).toEqual([
    ['reservation.remind', '2030-01-06T21:00:00.000Z'],
    ['reservation.expire', MONDAY_9],
    ['reservation.remind', '2030-01-07T21:00:00.000Z'],
    ['reservation.complete', TUESDAY_9],
    ['reservation.expire', TUESDAY_9],
    ['reservation.complete', '2030-01-09T08:00:00.000Z'],
  ]);
});

test('an unanswered request is cancelled by the system once its time has come', async () => {
  const pro = await professional();
  const future = await booking(pro, 'pending', MONDAY_9);
  const past = await booking(pro, 'pending', '2025-01-06T08:00:00Z');
  for (const reservationId of [future, past, past]) {
    await jobs.run(expireReservation, { reservationId });
  }
  expect([await statusOf(future), await statusOf(past)]).toEqual(['pending', 'cancelled']);
  expect(await kinds(past)).toEqual(['appointment_cancelled']);
  const seen = await t.call('GET', `reservations/${past}`, { userId: clientId, role: 'client' });
  expect(seen.json().cancellation).toMatchObject({ by: 'system', reason: '' });
});

test('a new time the client never answered counts as refused', async () => {
  const pro = await professional();
  const id = await booking(pro, 'rescheduling', '2025-01-06T08:00:00Z');
  await t.sql`INSERT INTO reschedule_proposals VALUES (${id}, ${MONDAY_9}, 'Late')`;
  await jobs.run(expireReservation, { reservationId: id });
  expect(await statusOf(id)).toBe('rescheduling');
  await t.sql`UPDATE reschedule_proposals SET proposed_starts_at = '2025-01-07T08:00:00Z'
    WHERE reservation_id = ${id}`;
  await jobs.run(expireReservation, { reservationId: id });
  expect(await statusOf(id)).toBe('refused');
  expect(await kinds(id)).toEqual(['appointment_refused', 'appointment_refused']);
});

test('an accepted appointment completes by itself, others are left alone', async () => {
  const pro = await professional();
  const done = await booking(pro, 'accepted', '2025-01-06T08:00:00Z');
  const moved = await booking(pro, 'accepted', MONDAY_9);
  const absent = await booking(pro, 'no_show', '2025-01-07T08:00:00Z');
  for (const reservationId of [done, moved, absent]) {
    await jobs.run(completeReservation, { reservationId });
  }
  expect(await Promise.all([done, moved, absent].map(statusOf))).toEqual([
    'completed',
    'accepted',
    'no_show',
  ]);
  expect(await kinds(done)).toEqual(['service_ended']);
});

test('three missed requests in a row suspend a hairdresser; an answer in between does not', async () => {
  const miss = async (pro: Pro, day: number) => {
    const id = await booking(pro, 'pending', `2025-02-0${day}T08:00:00Z`);
    await jobs.run(expireReservation, { reservationId: id });
  };
  const account = async (pro: Pro) =>
    (await t.sql`SELECT status, suspended_until FROM users WHERE id = ${pro.id}`)[0];

  const careless = await professional();
  await miss(careless, 1);
  await miss(careless, 2);
  expect((await account(careless))?.status).toBe('active');
  await miss(careless, 3);
  const suspended = await account(careless);
  expect(suspended?.status).toBe('suspended');
  const days = (suspended?.suspended_until.getTime() - Date.now()) / 86_400_000;
  expect(days).toBeCloseTo(7, 1);
  expect((await t.get(`hairdressers/${careless.id}`)).statusCode).toBe(404);

  // Back from the suspension, which ends by itself, the count starts again.
  await t.sql`UPDATE users SET suspended_until = '2020-01-01' WHERE id = ${careless.id}`;
  const isSuspended = async () => (await account(careless))?.suspended_until > new Date();
  await miss(careless, 4);
  await miss(careless, 5);
  expect(await isSuspended()).toBe(false);
  await miss(careless, 6);
  expect(await isSuspended()).toBe(true);

  const human = await professional();
  await miss(human, 1);
  await miss(human, 2);
  await booking(human, 'refused', '2025-02-05T08:00:00Z');
  await miss(human, 3);
  expect((await account(human))?.status).toBe('active');
});

test('requests replaced by a choice in the search are not missed answers', async () => {
  const pro = await professional();
  for (const day of [1, 2, 3]) {
    const id = await booking(pro, 'cancelled', `2025-03-0${day}T08:00:00Z`);
    await t.sql`INSERT INTO reservation_cancellations (reservation_id, cancelled_at)
      VALUES (${id}, now())`;
    await t.sql`INSERT INTO reservation_searches
      (reservation_id, started_at, search_until, closed_at, outcome)
      VALUES (${id}, now(), now(), now(), 'client_chose')`;
  }
  await t.app.get(PenaltyService).afterMissedAnswer(pro.id);
  const [account] = await t.sql`SELECT status FROM users WHERE id = ${pro.id}`;
  expect(account?.status).toBe('active');
});

test('a refusal still counts as an answer when the client then chose someone else', async () => {
  const pro = await professional();
  const miss = async (day: number) => {
    const id = await booking(pro, 'pending', `2025-04-0${day}T08:00:00Z`);
    await jobs.run(expireReservation, { reservationId: id });
  };
  await miss(1);
  await miss(2);
  const refused = await booking(pro, 'refused', '2025-04-03T08:00:00Z');
  await t.sql`INSERT INTO reservation_searches
    (reservation_id, started_at, search_until, closed_at, outcome)
    VALUES (${refused}, now(), now(), now(), 'client_chose')`;
  await miss(4);
  const [account] = await t.sql`SELECT status FROM users WHERE id = ${pro.id}`;
  expect(account?.status).toBe('active');
});
