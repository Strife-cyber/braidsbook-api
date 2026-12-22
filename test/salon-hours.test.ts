import 'reflect-metadata';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

// The fixture calendar: Monday 9-12 and 13-18, Tuesday 9-12, in Paris.
let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Hours braids');
});
afterAll(() => t.stop());

type As = NonNullable<Parameters<typeof t.call>[2]>;
type Method = Parameters<typeof t.call>[0];
const monday = '2030-01-07';
const hours = (startTime: string, endTime: string) => ({ startTime, endTime });

async function scene() {
  const salon = await t.fixtures.salon({ name: 'Chez Heures' });
  const owner: As = { userId: salon.ownerId, role: 'salon_owner' };
  const pro = await t.fixtures.hairdresser({ firstName: 'Awa', hours: false });
  await t.fixtures.member(salon.id, pro.id);
  await t.fixtures.salonService(salon.id, braids, [pro.id]);
  const member: As = { userId: pro.id, role: 'hairdresser' };
  const api = (method: Method, path: string, body?: object, as = owner) =>
    t.call(method, `salons/${salon.id}/${path}`, as, body);
  // The first local hours a client is offered that Monday.
  const offered = async () => {
    const query = `hairstyleId=${braids}&from=${monday}&to=${monday}`;
    const { days } = (await t.get(`salons/${salon.id}/availability?${query}`)).json();
    return (days[0]?.times ?? []).map(
      (time: { startsAt: string }) => new Date(time.startsAt).getUTCHours() + 1,
    );
  };
  return { salon, owner, pro, member, api, offered };
}
const plannedFor = (userId: string) =>
  t.sql`SELECT data->>'channel' AS channel, data->'notice' AS notice,
      extract(epoch FROM start_after - now()) / 60 AS minutes FROM pgboss.job
    WHERE name = 'account.notice' AND data->>'userId' = ${userId} ORDER BY 1`;

test('the owner sets the hours of the salon, and the team follows them', async () => {
  const { member, api, offered } = await scene();
  const before = await api('GET', 'opening-hours', undefined, member);
  expect(before.json()).toMatchObject({ timezone: 'Europe/Paris', daysOff: [], specialHours: [] });
  const weeklyHours = [{ weekday: 'monday', ...hours('10:00', '14:00') }];
  const saved = await api('PUT', 'opening-hours/weekly', { weeklyHours });
  expect([saved.statusCode, saved.json().weeklyHours]).toEqual([200, weeklyHours]);
  expect(await offered()).toEqual([10, 11]);

  const special = await api('PUT', `opening-hours/special-hours/${monday}`, {
    hours: [hours('15:00', '18:00')],
  });
  expect(special.json().specialHours).toHaveLength(1);
  expect(await offered()).toEqual([15]);
  const closed = await api('PUT', `opening-hours/days-off/${monday}`, { label: 'Holiday' });
  expect(closed.json().daysOff).toEqual([{ date: monday, label: 'Holiday' }]);
  expect(await offered()).toEqual([]);
  await api('DELETE', `opening-hours/days-off/${monday}`);
  const undone = await api('DELETE', `opening-hours/special-hours/${monday}`);
  expect(undone.json()).toMatchObject({ daysOff: [], specialHours: [] });
  expect(await offered()).toEqual([10, 11]);
});

test('the owner sets the hours of a member, who hears about it once', async () => {
  const { pro, member, api, offered } = await scene();
  const url = `hairdressers/${pro.id}/schedule`;
  const weeklyHours = [{ weekday: 'monday', ...hours('08:00', '11:30') }];
  expect((await api('PUT', `${url}/weekly`, { weeklyHours })).json().weeklyHours).toEqual(
    weeklyHours,
  );
  // Only while the salon is open: from 9.
  expect(await offered()).toEqual([9]);
  await api('PUT', `${url}/special-hours/${monday}`, { hours: [hours('13:00', '16:00')] });
  expect(await offered()).toEqual([13]);
  await api('PUT', `${url}/days-off/${monday}`, {});
  expect(await offered()).toEqual([]);
  await api('DELETE', `${url}/days-off/${monday}`);
  await api('DELETE', `${url}/special-hours/${monday}`);
  expect(await offered()).toEqual([9]);

  const own = (await t.call('GET', 'me/availability', member)).json();
  expect((await api('GET', url, undefined, member)).json()).toEqual(own);
  const planned = await plannedFor(pro.id);
  // Two only when the test crosses a quarter of an hour.
  expect([2, 4]).toContain(planned.length);
  expect(planned[0]?.notice).toEqual({ kind: 'salon_schedule_changed', name: 'Chez Heures' });
  expect(Number(planned[0]?.minutes)).toBeGreaterThan(14);
});

test('only the owner changes hours, and only of the active team', async () => {
  const [mine, other] = [await scene(), await scene()];
  const { pro, member, api } = mine;
  const week = { weeklyHours: [] };
  const schedule = `hairdressers/${pro.id}/schedule`;
  const colleague = await t.fixtures.hairdresser();
  await t.fixtures.member(mine.salon.id, colleague.id);
  const colleagueAs: As = { userId: colleague.id, role: 'hairdresser' };
  for (const as of [member, other.owner]) {
    expect((await api('PUT', 'opening-hours/weekly', week, as)).statusCode).toBe(403);
    expect((await api('PUT', `${schedule}/weekly`, week, as)).statusCode).toBe(403);
    expect((await api('DELETE', `${schedule}/days-off/${monday}`, undefined, as)).statusCode).toBe(
      403,
    );
  }
  expect((await api('GET', 'opening-hours', undefined, other.member)).statusCode).toBe(403);
  expect((await api('GET', schedule, undefined, colleagueAs)).statusCode).toBe(403);
  const foreign = `hairdressers/${other.pro.id}/schedule`;
  expect((await api('GET', foreign)).statusCode).toBe(404);
  expect((await api('PUT', `${foreign}/weekly`, week)).statusCode).toBe(404);
  const wrong = { weeklyHours: [{ weekday: 'monday', ...hours('12:00', '10:00') }] };
  expect((await api('PUT', 'opening-hours/weekly', wrong)).statusCode).toBe(422);
  expect((await api('PUT', 'opening-hours/days-off/soon', {})).statusCode).toBe(422);

  await t.sql`UPDATE salon_members SET status = 'suspended' WHERE hairdresser_id = ${pro.id}`;
  expect((await api('PUT', `${schedule}/weekly`, week)).statusCode).toBe(404);
});

test('the roster shows shifts, absences and bookings, day by day', async () => {
  const { salon, pro, member, api } = await scene();
  const away = await t.fixtures.hairdresser({ firstName: 'Zoe' });
  await t.fixtures.member(salon.id, away.id);
  await t.sql`INSERT INTO time_off (id, hairdresser_id, type, from_date, to_date, status)
    VALUES (gen_random_uuid(), ${away.id}, 'vacation', '2030-01-01', ${monday}, 'approved')`;
  const waiting = await t.fixtures.hairdresser();
  await t.fixtures.member(salon.id, waiting.id, 'pending');
  const clientId = await t.fixtures.user('client');
  const book = (startsAt: string, status: string, salonId: string | undefined = salon.id) =>
    t.fixtures.booking({
      clientId,
      hairdresserId: pro.id,
      hairstyleId: braids,
      placeId: salon.placeId,
      startsAt,
      status,
      ...(salonId && { salonId }),
    });
  await book('2030-01-07T09:00:00Z', 'accepted');
  await book('2030-01-07T13:00:00Z', 'pending');
  await book('2030-01-07T15:00:00Z', 'cancelled');
  // Already Tuesday in Paris.
  await book('2030-01-07T23:30:00Z', 'completed');

  const url = `roster?from=${monday}&to=2030-01-08`;
  const res = await api('GET', url, undefined, member);
  expect(res.statusCode).toBe(200);
  const { timezone, hairdressers, days } = res.json();
  expect(timezone).toBe('Europe/Paris');
  expect(hairdressers.map((one: { firstName: string }) => one.firstName)).toEqual(['Awa', 'Zoe']);
  expect(days).toEqual([
    {
      date: monday,
      entries: [
        {
          hairdresserId: pro.id,
          isAway: false,
          shifts: [hours('09:00', '12:00'), hours('13:00', '18:00')],
          workingMinutes: 480,
          bookings: 2,
          bookedMinutes: 120,
        },
        {
          hairdresserId: away.id,
          isAway: true,
          shifts: [],
          workingMinutes: 0,
          bookings: 0,
          bookedMinutes: 0,
        },
      ],
    },
    {
      date: '2030-01-08',
      entries: [
        expect.objectContaining({ bookings: 1, workingMinutes: 180 }),
        expect.objectContaining({ isAway: false, workingMinutes: 180 }),
      ],
    },
  ]);
  expect((await api('GET', url, undefined, (await scene()).owner)).statusCode).toBe(403);
  for (const range of ['from=2030-01-08&to=2030-01-07', 'from=2030-01-01&to=2030-02-01', '']) {
    expect((await api('GET', `roster?${range}`)).statusCode).toBe(422);
  }
});
