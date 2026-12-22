import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { timeOffNoticeText } from '../src/notifications/time-off-notice-text.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Away braids');
});
afterAll(() => t.stop());

type As = NonNullable<Parameters<typeof t.call>[2]>;
type Method = Parameters<typeof t.call>[0];
const days = (fromDate: string, toDate = fromDate) => ({ type: 'vacation', fromDate, toDate });
// A Monday, when the fixture calendar is open.
const week = days('2030-01-07', '2030-01-11');

async function scene() {
  const salon = await t.fixtures.salon({ name: 'Chez Repos' });
  const owner: As = { userId: salon.ownerId, role: 'salon_owner' };
  const pro = await t.fixtures.hairdresser({ firstName: 'Awa', lastName: 'Ba' });
  await t.fixtures.member(salon.id, pro.id);
  await t.fixtures.salonService(salon.id, braids, [pro.id]);
  const member: As = { userId: pro.id, role: 'hairdresser' };
  const api = (method: Method, path: string, body?: object, as = owner) =>
    t.call(method, `salons/${salon.id}/${path}`, as, body);
  const ask = (body: object, as = member) => t.call('POST', 'me/time-off', as, body);
  const isOffered = async () => {
    const query = `hairstyleId=${braids}&from=2030-01-07&to=2030-01-07`;
    return (await t.get(`salons/${salon.id}/availability?${query}`)).json().days.length > 0;
  };
  return { salon, owner, pro, member, api, ask, isOffered };
}
const noticesOf = async (userId: string) =>
  (
    await t.sql`SELECT data->'notice' AS notice FROM pgboss.job WHERE name = 'account.notice'
      AND data->>'userId' = ${userId} AND data->>'channel' = 'push' ORDER BY created_on`
  ).map((row) => row.notice);

test('a request is approved, stops new bookings, and can still be refused', async () => {
  const { salon, owner, pro, member, api, ask, isOffered } = await scene();
  const clientId = await t.fixtures.user('client');
  const booking = { clientId, hairdresserId: pro.id, hairstyleId: braids, placeId: salon.placeId };
  await t.fixtures.booking({
    ...booking,
    salonId: salon.id,
    startsAt: '2030-01-07T09:00:00Z',
    status: 'accepted',
  });
  const asked = await ask({ ...week, reason: 'Family' });
  expect(asked.statusCode).toBe(201);
  const request = asked.json();
  expect(request).toEqual({
    id: expect.any(String),
    hairdresser: { id: pro.id, firstName: 'Awa', lastName: 'Ba', avatarUrl: null },
    ...week,
    reason: 'Family',
    status: 'pending',
    conflictingReservations: 1,
  });
  expect(await isOffered()).toBe(true);
  expect((await api('GET', 'time-off?status=pending')).json()).toMatchObject({
    items: [request],
    total: 1,
  });

  const url = `time-off/${request.id}`;
  const approved = await api('POST', `${url}/approve`, {});
  expect([approved.statusCode, approved.json().status]).toEqual([200, 'approved']);
  expect(await isOffered()).toBe(false);
  expect((await api('POST', `${url}/approve`, {})).json().code).toBe('time_off.already_answered');
  const undo = await t.call('DELETE', `me/time-off/${request.id}`, member);
  expect(undo.json().code).toBe('time_off.already_answered');

  const refused = await api('POST', `${url}/reject`, { reason: 'Too busy' });
  expect(refused.json().status).toBe('rejected');
  expect(await isOffered()).toBe(true);
  expect(await noticesOf(owner.userId)).toMatchObject([
    { kind: 'time_off_requested', name: 'Awa Ba', fromDate: week.fromDate },
  ]);
  expect(await noticesOf(pro.id)).toMatchObject([
    { kind: 'time_off_approved', name: 'Chez Repos' },
    { kind: 'time_off_rejected', reason: 'Too busy' },
  ]);
});

test('time off entered by the owner is approved at once', async () => {
  const { pro, api, isOffered } = await scene();
  const res = await api('POST', `hairdressers/${pro.id}/time-off`, { ...week, type: 'sick' });
  expect([res.statusCode, res.json().status]).toEqual([201, 'approved']);
  expect(await isOffered()).toBe(false);
  expect((await noticesOf(pro.id))[0].kind).toBe('time_off_added');
});

test('two absences do not overlap, even when asked at once', async () => {
  const { member, ask } = await scene();
  const sent = await Promise.all([ask(week), ask(days('2030-01-11', '2030-01-14'))]);
  expect(sent.map((res) => res.statusCode).toSorted()).toEqual([201, 409]);
  const kept = sent.find((res) => res.statusCode === 201)?.json();
  expect(sent.find((res) => res.statusCode === 409)?.json().code).toBe('time_off.overlap');
  expect((await t.call('DELETE', `me/time-off/${kept.id}`, member)).statusCode).toBe(204);
  expect((await ask(week)).statusCode).toBe(201);
  expect((await t.call('GET', 'me/time-off', member)).json().total).toBe(1);
});

test('the salon list is filtered by person and dates', async () => {
  const { salon, api, ask } = await scene();
  const other = await t.fixtures.hairdresser({ firstName: 'Zoe' });
  await t.fixtures.member(salon.id, other.id);
  await ask(week);
  await ask(days('2030-03-01'), { userId: other.id, role: 'hairdresser' });
  const names = async (query: string) =>
    (await api('GET', `time-off?${query}`))
      .json()
      .items.map((item: { hairdresser: { firstName: string } }) => item.hairdresser.firstName);
  expect(await names('')).toEqual(['Zoe', 'Awa']);
  expect(await names(`hairdresserId=${other.id}`)).toEqual(['Zoe']);
  expect(await names('from=2030-01-11&to=2030-02-01')).toEqual(['Awa']);
  expect(await names('from=2030-01-12&to=2030-02-01')).toEqual([]);
});

test('who may ask, answer and look', async () => {
  const [mine, other] = [await scene(), await scene()];
  const request = (await mine.ask(week)).json();
  const alone: As = { userId: (await t.fixtures.hairdresser()).id, role: 'hairdresser' };
  expect((await mine.ask(week, alone)).json().code).toBe('time_off.no_salon');
  for (const as of [mine.member, other.owner]) {
    expect((await mine.api('GET', 'time-off', undefined, as)).statusCode).toBe(403);
    const approve = await mine.api('POST', `time-off/${request.id}/approve`, {}, as);
    expect(approve.statusCode).toBe(403);
    const add = await mine.api('POST', `hairdressers/${mine.pro.id}/time-off`, week, as);
    expect(add.statusCode).toBe(403);
  }
  const foreign = await other.api('POST', `time-off/${request.id}/approve`, {});
  expect(foreign.statusCode).toBe(404);
  const notTheirs = await other.api('POST', `hairdressers/${mine.pro.id}/time-off`, week);
  expect(notTheirs.statusCode).toBe(404);
  const stolen = await t.call('DELETE', `me/time-off/${request.id}`, other.member);
  expect(stolen.statusCode).toBe(404);
  expect((await mine.api('POST', `time-off/${uuidv7()}/reject`, {})).statusCode).toBe(404);
  for (const bad of [
    days('2030-01-08', '2030-01-07'),
    days('2020-01-01'),
    days('2030-01-01', '2032-01-01'),
    { ...week, type: 'party' },
  ]) {
    expect((await other.ask(bad)).statusCode).toBe(422);
  }
});

test('leaving the salon drops the requests, and frees the member to undo the rest', async () => {
  const { salon, pro, member, api, ask } = await scene();
  await ask(week);
  const added = await api('POST', `hairdressers/${pro.id}/time-off`, days('2030-05-01'));
  await t.call('POST', `salons/${salon.id}/leave`, member, {});
  const left = (await t.call('GET', 'me/time-off', member)).json();
  expect(left.items.map((item: { id: string }) => item.id)).toEqual([added.json().id]);
  const undo = await t.call('DELETE', `me/time-off/${added.json().id}`, member);
  expect(undo.statusCode).toBe(204);
});

test('dates are written in the language of the reader', () => {
  const notice = { kind: 'time_off_approved', name: 'Chez Repos', ...week, reason: '' } as const;
  expect(timeOffNoticeText(notice, 'fr').body).toMatch(/7.*11 janvier 2030/);
  expect(timeOffNoticeText(notice, 'en').body).toMatch(/January 7.*11, 2030/);
});
