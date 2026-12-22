import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

// The fixture calendar: Monday 9-12 and 13-18, Tuesday 9-12, in Paris (UTC+1 in January).
const week = 'from=2030-01-07&to=2030-01-13';
let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
let clientId: string;

type Day<T> = { date: string; times: T[] };
const of = async (path: string, query = week) => {
  const res = await t.get(`${path}/availability?hairstyleId=${braids}&${query}`);
  expect(res.statusCode).toBe(200);
  return res.json();
};
const hours = (days: Day<string>[], date: string) =>
  days.find((day) => day.date === date)?.times.map((time) => time.slice(11, 16)) ?? [];
const independent = async () => {
  const pro = await t.fixtures.hairdresser();
  await t.fixtures.service(pro.id, braids);
  return pro;
};

beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Availability braids');
  clientId = await t.fixtures.user('client');
});
afterAll(() => t.stop());

test('free times come from the weekly hours and the length of the service', async () => {
  const pro = await independent();
  const body = await of(`hairdressers/${pro.id}`);
  expect(body).toMatchObject({ timezone: 'Europe/Paris', durationMinutes: 90 });
  expect(body.days.map((day: Day<string>) => day.date)).toEqual(['2030-01-07', '2030-01-08']);
  expect(hours(body.days, '2030-01-07')).toEqual([
    '08:00',
    '09:00',
    '12:00',
    '13:00',
    '14:00',
    '15:00',
  ]);
  expect(hours(body.days, '2030-01-08')).toEqual(['08:00', '09:00']);
});

test('live bookings and proposed new times take their place, finished ones do not', async () => {
  const pro = await independent();
  const book = (startsAt: string, status: string) =>
    t.fixtures.booking({
      clientId,
      hairdresserId: pro.id,
      hairstyleId: braids,
      placeId: pro.placeId,
      startsAt,
      status,
    });
  await book('2030-01-07T08:00:00Z', 'pending');
  await book('2030-01-07T14:00:00Z', 'cancelled');
  const moving = await book('2030-01-07T13:00:00Z', 'rescheduling');
  await t.sql`INSERT INTO reschedule_proposals (reservation_id, proposed_starts_at, reason)
    VALUES (${moving}, '2030-01-08T08:00:00Z', 'Late')`;
  const { days } = await of(`hairdressers/${pro.id}`);
  expect(hours(days, '2030-01-07')).toEqual(['09:00', '14:00', '15:00']);
  expect(hours(days, '2030-01-08')).toEqual(['09:00']);
  // Asking only for the proposed day still sees the proposal.
  const tuesday = await of(`hairdressers/${pro.id}`, 'from=2030-01-08&to=2030-01-08');
  expect(hours(tuesday.days, '2030-01-08')).toEqual(['09:00']);
});

test('days off, special hours and approved time off are respected', async () => {
  const pro = await independent();
  await t.sql`INSERT INTO calendar_days_off (calendar_id, on_date) VALUES (${pro.calendarId}, '2030-01-07')`;
  await t.sql`INSERT INTO calendar_special_hours (calendar_id, on_date, start_time, end_time)
    VALUES (${pro.calendarId}, '2030-01-12', '20:00', '22:00')`;
  const absence = uuidv7();
  await t.sql`INSERT INTO time_off (id, hairdresser_id, type, from_date, to_date)
    VALUES (${absence}, ${pro.id}, 'sick', '2030-01-08', '2030-01-09')`;
  const dates = async () =>
    (await of(`hairdressers/${pro.id}`)).days.map((day: Day<string>) => day.date);
  expect(await dates()).toEqual(['2030-01-08', '2030-01-12']);
  await t.sql`UPDATE time_off SET status = 'approved' WHERE id = ${absence}`;
  expect(await dates()).toEqual(['2030-01-12']);
});

test('a salon shows every free time of its team, and one person on request', async () => {
  const salon = await t.fixtures.salon();
  const [ana, zoe] = [
    await t.fixtures.hairdresser(),
    await t.fixtures.hairdresser({ hours: false }),
  ];
  for (const person of [ana, zoe]) await t.fixtures.member(salon.id, person.id);
  await t.fixtures.salonService(salon.id, braids, [ana.id, zoe.id]);
  await t.fixtures.booking({
    clientId,
    hairdresserId: ana.id,
    hairstyleId: braids,
    placeId: salon.placeId,
    startsAt: '2030-01-08T08:00:00Z',
    status: 'accepted',
  });
  const tuesday = 'from=2030-01-08&to=2030-01-08';
  // 150 minutes only fit at 9:00. Zoe has no hours of her own and follows the salon.
  const time = { startsAt: '2030-01-08T08:00:00.000Z', hairdresserIds: [zoe.id] };
  const body = await of(`salons/${salon.id}`, tuesday);
  expect(body).toEqual({ timezone: 'Europe/Paris', days: [{ date: '2030-01-08', times: [time] }] });
  const onlyAna = `${tuesday}&hairdresserId=${ana.id}`;
  expect((await of(`salons/${salon.id}`, onlyAna)).days).toEqual([]);

  const monday = await of(`salons/${salon.id}`, 'from=2030-01-07&to=2030-01-07');
  expect(monday.days[0].times[0].hairdresserIds.toSorted()).toEqual([ana.id, zoe.id].toSorted());
  await t.sql`INSERT INTO calendar_days_off (calendar_id, on_date) VALUES (${salon.calendarId}, '2030-01-07')`;
  expect((await of(`salons/${salon.id}`, 'from=2030-01-07&to=2030-01-07')).days).toEqual([]);

  // Staff who follow the salon's hours are listed as working on its open days.
  const listed = async (date: string) =>
    (await t.get(`hairdressers?salonId=${salon.id}&availableOn=${date}`)).json().total;
  expect([await listed('2030-01-08'), await listed('2030-01-07')]).toEqual([2, 0]);
});

test('past dates are empty; unknown people, services and bad ranges are refused', async () => {
  const pro = await independent();
  expect((await of(`hairdressers/${pro.id}`, 'from=2020-01-06&to=2020-01-07')).days).toEqual([]);
  const status = async (path: string, query: string) =>
    (await t.get(`${path}/availability?${query}`)).statusCode;
  const mine = `hairdressers/${pro.id}`;
  expect(await status(`hairdressers/${uuidv7()}`, `hairstyleId=${braids}&${week}`)).toBe(404);
  expect(await status(`salons/${uuidv7()}`, `hairstyleId=${braids}&${week}`)).toBe(404);
  expect(await status(mine, `hairstyleId=${uuidv7()}&${week}`)).toBe(404);
  expect(await status(mine, week)).toBe(422);
  expect(await status(mine, `hairstyleId=${braids}&from=2030-01-07&to=2030-01-06`)).toBe(422);
  expect(await status(mine, `hairstyleId=${braids}&from=2030-01-01&to=2030-06-01`)).toBe(422);
});
