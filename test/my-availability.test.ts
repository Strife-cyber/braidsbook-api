import 'reflect-metadata';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { weeklyHoursSchema } from '../src/availability/hours.contracts.js';
import { startTestApp } from './support/fixtures.js';

// The fixture calendar: Monday 9-12 and 13-18, Tuesday 9-12, in Paris.
let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;

beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Timed braids');
});
afterAll(() => t.stop());

const professional = async () => {
  const pro = await t.fixtures.hairdresser();
  await t.fixtures.service(pro.id, braids);
  const as = { userId: pro.id, role: 'hairdresser' } as const;
  return {
    ...pro,
    call: (method: 'GET' | 'PUT' | 'DELETE', url = '', body?: object) =>
      t.call(method, `me/availability${url}`, as, body),
    // What a client is offered that Monday, in local hours.
    offered: async (date = '2030-01-07') => {
      const query = `hairstyleId=${braids}&from=${date}&to=${date}`;
      const { days } = (await t.get(`hairdressers/${pro.id}/availability?${query}`)).json();
      return (days[0]?.times ?? []).map((time: string) => new Date(time).getUTCHours() + 1);
    },
  };
};
const hours = (startTime: string, endTime: string) => ({ startTime, endTime });

test('the week is replaced as a whole and clients see it at once', async () => {
  const pro = await professional();
  const before = (await pro.call('GET')).json();
  expect(before).toMatchObject({ timezone: 'Europe/Paris', daysOff: [], specialHours: [] });
  expect(before.weeklyHours).toHaveLength(3);
  const weeklyHours = [{ weekday: 'monday', ...hours('10:00', '13:00') }];
  const saved = await pro.call('PUT', '/weekly', { weeklyHours });
  expect(saved.statusCode).toBe(200);
  expect(saved.json().weeklyHours).toEqual(weeklyHours);
  expect(await pro.offered()).toEqual([10, 11]);
  expect((await pro.call('PUT', '/weekly', { weeklyHours: [] })).json().weeklyHours).toEqual([]);
});

test('a day off closes the day, special hours replace it, and both can be undone', async () => {
  const pro = await professional();
  const special = [hours('14:00', '16:00'), hours('19:00', '21:00')];
  const saved = await pro.call('PUT', '/special-hours/2030-01-07', { hours: special.toReversed() });
  expect(saved.json().specialHours).toEqual([{ date: '2030-01-07', hours: special }]);
  expect(await pro.offered()).toEqual([14, 19]);

  await pro.call('PUT', '/days-off/2030-01-07', {});
  const labelled = await pro.call('PUT', '/days-off/2030-01-07', { label: 'Wedding' });
  expect(labelled.json().daysOff).toEqual([{ date: '2030-01-07', label: 'Wedding' }]);
  expect(await pro.offered()).toEqual([]);

  await pro.call('DELETE', '/days-off/2030-01-07');
  const undone = await pro.call('DELETE', '/special-hours/2030-01-07');
  expect(undone.json()).toMatchObject({ daysOff: [], specialHours: [] });
  expect(await pro.offered()).toEqual([9, 10, 13, 14, 15, 16]);
});

test('past dates are left out', async () => {
  const pro = await professional();
  await t.sql`INSERT INTO calendar_days_off VALUES (${pro.calendarId}, '2020-01-07', 'Old')`;
  await t.sql`INSERT INTO calendar_special_hours VALUES (${pro.calendarId}, '2020-01-07', '09:00', '10:00')`;
  expect((await pro.call('GET')).json()).toMatchObject({ daysOff: [], specialHours: [] });
});

test('two weeks saved at once do not mix', async () => {
  const pro = await professional();
  const week = (start: string, end: string) =>
    pro.call('PUT', '/weekly', { weeklyHours: [{ weekday: 'friday', ...hours(start, end) }] });
  const sent = await Promise.all([week('08:00', '12:00'), week('10:00', '18:00')]);
  expect(sent.map((res) => res.statusCode)).toEqual([200, 200]);
  expect((await pro.call('GET')).json().weeklyHours).toHaveLength(1);
});

test('hours must go forward and not overlap', async () => {
  const day = (...list: { startTime: string; endTime: string }[]) =>
    weeklyHoursSchema.safeParse(list.map((h) => ({ weekday: 'monday', ...h }))).success;
  expect(day(hours('13:00', '18:00'), hours('09:00', '13:00'))).toBe(true);
  expect(day(hours('09:00', '13:00'), hours('12:00', '18:00'))).toBe(false);
  expect(day(hours('09:00', '18:00'), hours('10:00', '11:00'), hours('12:00', '13:00'))).toBe(
    false,
  );
  expect(day(hours('12:00', '12:00'))).toBe(false);
  const pro = await professional();
  const twice = { hours: [hours('09:00', '12:00'), hours('09:00', '12:00')] };
  expect((await pro.call('PUT', '/special-hours/2030-01-07', twice)).statusCode).toBe(422);
  expect((await pro.call('PUT', '/special-hours/2030-01-07', { hours: [] })).statusCode).toBe(422);
  expect((await pro.call('PUT', '/days-off/2030-02-30', {})).statusCode).toBe(422);
});

test('only hairdressers have an availability', async () => {
  const client = { userId: await t.fixtures.user('client'), role: 'client' } as const;
  expect((await t.call('GET', 'me/availability', client)).statusCode).toBe(403);
  expect((await t.call('GET', 'me/availability')).statusCode).toBe(401);
});
