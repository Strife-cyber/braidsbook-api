import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

// The fixture calendar: Monday 9-12 and 13-18, Tuesday 9-12, in Paris (UTC+1 in January).
const MONDAY_9 = '2030-01-07T08:00:00Z';
const TUESDAY_9 = '2030-01-08T08:00:00.000Z';
const LAST_YEAR = '2025-01-06T08:00:00Z';
let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;

beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Changed braids');
});
afterAll(() => t.stop());

// A new client, hairdresser and booking of one hour for each test.
async function scene(status = 'pending', startsAt = MONDAY_9) {
  const clientId = await t.fixtures.user('client');
  const pro = await t.fixtures.hairdresser();
  await t.fixtures.service(pro.id, braids);
  const booking = { clientId, hairdresserId: pro.id, hairstyleId: braids, placeId: pro.placeId };
  const id = await t.fixtures.booking({ ...booking, startsAt, status });
  const client = { userId: clientId, role: 'client' } as const;
  const hairdresser = { userId: pro.id, role: 'hairdresser' } as const;
  const act = (as: Parameters<typeof t.call>[2], action: string, body?: object) =>
    t.call('POST', `reservations/${id}/${action}`, as, body);
  const told = async () =>
    (
      await t.sql`SELECT user_id, kind FROM notifications WHERE reservation_id = ${id} ORDER BY id`
    ).map((row) => [row.user_id, row.kind]);
  return { id, booking, client, hairdresser, act, told };
}
const code = async (res: ReturnType<typeof t.call>) => (await res).json().code;

test('the hairdresser accepts, and the client is told', async () => {
  const s = await scene();
  const res = await s.act(s.hairdresser, 'accept');
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({ id: s.id, status: 'accepted' });
  expect(await s.told()).toEqual([[s.client.userId, 'appointment_accepted']]);
  expect(await code(s.act(s.hairdresser, 'accept'))).toBe('reservation.status_conflict');
});

test('refusing frees the time for someone else', async () => {
  const s = await scene();
  expect((await s.act(s.hairdresser, 'refuse')).json().status).toBe('refused');
  expect(await s.told()).toEqual([[s.client.userId, 'appointment_refused']]);
  const again = { hairstyleId: braids, hairdresserId: s.hairdresser.userId, mode: 'pro_place' };
  const other = { userId: await t.fixtures.user('client'), role: 'client' } as const;
  const res = await t.call('POST', 'reservations', other, { ...again, startsAt: MONDAY_9 });
  expect(res.statusCode).toBe(201);
});

test('either side cancels, with a reason, and the discount comes back', async () => {
  const s = await scene('accepted');
  const coupon = uuidv7();
  await t.sql`INSERT INTO coupons (id, code, client_id, discount_type, discount_value, valid_from, valid_until)
    VALUES (${coupon}, ${coupon}, ${s.client.userId}, 'percentage', 10, '2020-01-01', '2040-01-01')`;
  await t.sql`INSERT INTO coupon_redemptions VALUES (${coupon}, ${s.id}, 450)`;
  const res = await s.act(s.client, 'cancel', { reason: 'Sick' });
  expect(res.json()).toMatchObject({
    status: 'cancelled',
    cancellation: { by: 'client', reason: 'Sick' },
    discount: { amount: 0 },
  });
  expect(await t.sql`SELECT 1 FROM coupon_redemptions WHERE coupon_id = ${coupon}`).toHaveLength(0);
  expect(await s.told()).toEqual([[s.hairdresser.userId, 'appointment_cancelled']]);

  const other = await scene();
  const cancelled = (await other.act(other.hairdresser, 'cancel', {})).json();
  expect(cancelled.cancellation).toMatchObject({ by: 'hairdresser', reason: '' });
});

test('an appointment ends as completed or no-show, only once it has started', async () => {
  const soon = await scene('accepted');
  expect(await code(soon.act(soon.hairdresser, 'complete'))).toBe('reservation.not_started');
  expect(await code(soon.act(soon.hairdresser, 'no-show'))).toBe('reservation.not_started');
  const done = await scene('accepted', LAST_YEAR);
  expect((await done.act(done.hairdresser, 'complete')).json().status).toBe('completed');
  expect(await done.told()).toEqual([[done.client.userId, 'service_ended']]);
  expect(await code(done.act(done.client, 'cancel', {}))).toBe('reservation.status_conflict');
  const absent = await scene('accepted', LAST_YEAR);
  expect((await absent.act(absent.hairdresser, 'no-show')).json().status).toBe('no_show');
  expect(await absent.told()).toEqual([]);
  const late = await scene('pending', LAST_YEAR);
  expect(await code(late.act(late.hairdresser, 'accept'))).toBe('reservation.already_started');
});

test('a new time is proposed, replaced, then accepted by the client', async () => {
  const s = await scene('accepted');
  const propose = (startsAt: string) =>
    s.act(s.hairdresser, 'reschedule-proposal', { startsAt, reason: 'Late start' });
  // Half an hour later overlaps the booking itself, which is fine: it is the one that moves.
  expect((await propose('2030-01-07T08:30:00Z')).json()).toMatchObject({
    status: 'rescheduling',
    startsAt: '2030-01-07T08:00:00.000Z',
    proposal: { startsAt: '2030-01-07T08:30:00.000Z', reason: 'Late start' },
  });
  expect((await propose(TUESDAY_9)).json().proposal.startsAt).toBe(TUESDAY_9);
  expect((await s.act(s.hairdresser, 'reschedule-proposal/accept')).statusCode).toBe(403);
  expect((await s.act(s.client, 'reschedule-proposal/accept')).json()).toMatchObject({
    status: 'accepted',
    startsAt: TUESDAY_9,
    proposal: null,
  });
  expect((await s.told()).at(-1)).toEqual([s.hairdresser.userId, 'appointment_accepted']);
});

test('a refused proposal ends the booking', async () => {
  const s = await scene('accepted');
  await s.act(s.hairdresser, 'reschedule-proposal', { startsAt: TUESDAY_9, reason: 'Late' });
  const res = await s.act(s.client, 'reschedule-proposal/refuse');
  expect(res.json()).toMatchObject({ status: 'refused', proposal: null });
  expect(await code(s.act(s.client, 'reschedule-proposal/refuse'))).toBe(
    'reservation.status_conflict',
  );
});

test('a proposed time must be free, and a proposal needs an accepted booking', async () => {
  const s = await scene('accepted');
  await t.fixtures.booking({ ...s.booking, startsAt: TUESDAY_9, status: 'accepted' });
  const propose = (startsAt: string) =>
    code(s.act(s.hairdresser, 'reschedule-proposal', { startsAt, reason: 'Late' }));
  expect(await propose(TUESDAY_9)).toBe('reservation.overlap');
  expect(await propose('2030-01-09T08:00:00Z')).toBe('reservation.time_unavailable');
  expect(await propose('2020-01-06T08:00:00Z')).toBe('reservation.time_unavailable');
  expect(await code(s.act(s.hairdresser, 'reschedule-proposal', {}))).toBe(
    'common.validation_failed',
  );
  // A failed proposal leaves the booking as it was.
  expect((await t.call('GET', `reservations/${s.id}`, s.client)).json().status).toBe('accepted');
  const pending = await scene();
  const early = { startsAt: TUESDAY_9, reason: 'Late' };
  const refused = pending.act(pending.hairdresser, 'reschedule-proposal', early);
  expect(await code(refused)).toBe('reservation.status_conflict');
});

test('the time was taken before the client accepted the proposal', async () => {
  const s = await scene('accepted');
  await s.act(s.hairdresser, 'reschedule-proposal', { startsAt: TUESDAY_9, reason: 'Late' });
  await t.fixtures.booking({ ...s.booking, startsAt: TUESDAY_9, status: 'accepted' });
  expect(await code(s.act(s.client, 'reschedule-proposal/accept'))).toBe('reservation.overlap');
  const after = (await t.call('GET', `reservations/${s.id}`, s.client)).json();
  expect(after).toMatchObject({ status: 'rescheduling', proposal: { startsAt: TUESDAY_9 } });
});

test('accepting and cancelling at the same moment: the booking ends in one clear state', async () => {
  const s = await scene();
  await Promise.all([s.act(s.hairdresser, 'accept'), s.act(s.client, 'cancel', {})]);
  // Whoever came first, the client's cancellation stands: accepted bookings can be cancelled.
  const [row] = await t.sql`SELECT status FROM reservations WHERE id = ${s.id}`;
  expect(row?.status).toBe('cancelled');
});

test('the salon owner acts for the salon; both the client and the hairdresser are told', async () => {
  const s = await scene();
  const salon = await t.fixtures.salon();
  await t.sql`UPDATE reservations SET salon_id = ${salon.id} WHERE id = ${s.id}`;
  const owner = { userId: salon.ownerId, role: 'salon_owner' } as const;
  expect((await s.act(owner, 'accept')).statusCode).toBe(200);
  expect((await s.told()).map(([userId]) => userId).toSorted()).toEqual(
    [s.client.userId, s.hairdresser.userId].toSorted(),
  );
});

test('strangers get 404, the wrong side 403, visitors 401', async () => {
  const s = await scene();
  const stranger = { userId: (await t.fixtures.hairdresser()).id, role: 'hairdresser' } as const;
  expect((await s.act(stranger, 'accept')).statusCode).toBe(404);
  expect((await s.act(s.client, 'accept')).statusCode).toBe(403);
  expect((await s.act(undefined, 'accept')).statusCode).toBe(401);
  expect((await t.call('POST', 'reservations/nope/accept', s.hairdresser)).statusCode).toBe(422);
  expect((await s.act(s.client, 'cancel', { reason: 'x'.repeat(501) })).statusCode).toBe(422);
});

test('a booking of a salon is not moved once they are gone from it, or it has closed', async () => {
  const s = await scene('accepted');
  const salon = await t.fixtures.salon();
  await t.sql`UPDATE reservations SET salon_id = ${salon.id} WHERE id = ${s.id}`;
  const propose = () =>
    s.act(s.hairdresser, 'reschedule-proposal', { startsAt: TUESDAY_9, reason: 'Late' });
  const join = async () => {
    await t.fixtures.member(salon.id, s.hairdresser.userId);
    await t.fixtures.salonService(salon.id, braids, [s.hairdresser.userId]);
  };

  expect((await propose()).json().code).toBe('reservation.time_unavailable');
  await join();
  expect((await propose()).statusCode).toBe(200);
  await t.sql`UPDATE salons SET status = 'closed' WHERE id = ${salon.id}`;
  expect(await code(s.act(s.client, 'reschedule-proposal/accept'))).toBe(
    'reservation.time_unavailable',
  );
  await t.sql`UPDATE salons SET status = 'active' WHERE id = ${salon.id}`;
  await t.sql`DELETE FROM salon_members WHERE hairdresser_id = ${s.hairdresser.userId}`;
  expect(await code(s.act(s.client, 'reschedule-proposal/accept'))).toBe(
    'reservation.time_unavailable',
  );
});
