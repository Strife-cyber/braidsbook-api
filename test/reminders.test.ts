import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { remindAppointment } from '../src/booking/reservation-jobs.js';
import { openSearch } from '../src/booking/search/search-plan.js';
import { Clock } from '../src/common/clock/clock.js';
import { JobService } from '../src/jobs/jobs.service.js';
import { Mailer, type MailMessage } from '../src/mail/mailer.js';
import { pushNotification } from '../src/notifications/notification.service.js';
import { emailNotification } from '../src/notifications/notification-email.service.js';
import { PushSender } from '../src/notifications/push-sender.js';
import { nightAround } from '../src/notifications/quiet-hours.service.js';
import { startTestApp } from './support/fixtures.js';

// The fixture calendar: Monday 9-12 and 13-18, in Paris (UTC+1 in January).
const MONDAY_9 = '2030-01-07T08:00:00.000Z';
const MONDAY_16 = '2030-01-07T15:00:00.000Z';
let t: Awaited<ReturnType<typeof startTestApp>>;
let jobs: JobService;
let clock: Clock;
const pushed: string[] = [];
const mails: MailMessage[] = [];

beforeAll(async () => {
  t = await startTestApp();
  jobs = t.app.get(JobService);
  clock = t.app.get(Clock);
  vi.spyOn(t.app.get(PushSender), 'send').mockImplementation(async (_token, push) => {
    pushed.push(push.data.type ?? '');
    return 'sent';
  });
  vi.spyOn(t.app.get(Mailer), 'send').mockImplementation(async (mail) => {
    mails.push(mail);
  });
});
afterAll(() => t.stop());
beforeEach(() => {
  pushed.length = 0;
  mails.length = 0;
});

const setNow = (iso: string) => vi.spyOn(clock, 'now').mockReturnValue(new Date(iso));

async function scene() {
  const braids = await t.fixtures.hairstyle('Reminded braids');
  const neighbour = async (latitude: number) => {
    const pro = await t.fixtures.hairdresser({ firstName: 'Pro', latitude, longitude: 20 });
    await t.fixtures.service(pro.id, braids);
    const as = { userId: pro.id, role: 'hairdresser' } as const;
    await phone(as);
    return as;
  };
  const client = { userId: await t.fixtures.user('client', 'Cleo'), role: 'client' } as const;
  await phone(client);
  const pro = await neighbour(20);
  const book = async (startsAt: string) => {
    const body = { hairstyleId: braids, hairdresserId: pro.userId, startsAt, mode: 'pro_place' };
    const res = await t.call('POST', 'reservations', client, body);
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  };
  return { client, pro, neighbour, book };
}
type As = NonNullable<Parameters<typeof t.call>[2]>;
const phone = (as: As) =>
  t.call('PUT', 'me/devices', as, { deviceId: uuidv7(), platform: 'ios', pushToken: uuidv7() });

const planned = async (id: string, name: string) =>
  (
    await t.sql`SELECT start_after FROM pgboss.job
      WHERE data->>'reservationId' = ${id} AND name = ${name} ORDER BY start_after`
  ).map((row) => row.start_after.toISOString());
async function told(as: As, kind: string) {
  const rows = await t.sql`SELECT id FROM notifications
    WHERE user_id = ${as.userId} AND kind = ${kind} ORDER BY id`;
  return rows.map((row) => row.id as string);
}
const nudgesOf = async (id: string | undefined) =>
  (
    await t.sql`SELECT start_after FROM pgboss.job WHERE name = 'notification.push'
      AND data->>'notificationId' = ${id ?? ''} AND data->>'isNudge' = 'true' ORDER BY start_after`
  ).map((row) => row.start_after.toISOString());

test('the night is found by the clocks of the place, summer time included', () => {
  const quiet = { startHour: 22, endHour: 7 };
  const night = (iso: string, zone: string) => {
    const found = nightAround(new Date(iso), zone, quiet);
    return found && [found.start, found.end].map((at) => new Date(at).toISOString());
  };
  const paris = ['2030-01-06T21:00:00.000Z', '2030-01-07T06:00:00.000Z'];
  expect(night('2030-01-06T21:00:00Z', 'Europe/Paris')).toEqual(paris);
  expect(night('2030-01-07T05:59:00Z', 'Europe/Paris')).toEqual(paris);
  expect(night('2030-01-07T06:00:00Z', 'Europe/Paris')).toBeUndefined();
  expect(night('2030-01-07T05:59:00Z', 'America/Toronto')?.[1]).toBe('2030-01-07T12:00:00.000Z');
  // Clocks go forward during this night, which is an hour shorter.
  expect(night('2030-03-30T23:00:00Z', 'Europe/Paris')).toEqual([
    '2030-03-30T21:00:00.000Z',
    '2030-03-31T05:00:00.000Z',
  ]);
});

test('both are reminded once, six hours before or the evening before', async () => {
  setNow('2030-01-02T10:00:00Z');
  const s = await scene();
  const [early, late] = [await s.book(MONDAY_9), await s.book(MONDAY_16)];
  for (const id of [early, late]) await t.call('POST', `reservations/${id}/accept`, s.pro);
  expect(await planned(early, 'reservation.remind')).toEqual(['2030-01-06T21:00:00.000Z']);
  expect(await planned(late, 'reservation.remind')).toEqual(['2030-01-07T09:00:00.000Z']);

  setNow('2030-01-07T09:00:00Z');
  const job = { reservationId: late, startsAt: MONDAY_16 };
  await jobs.run(remindAppointment, { ...job, startsAt: MONDAY_9 });
  expect(await told(s.client, 'appointment_reminder')).toEqual([]);
  await jobs.run(remindAppointment, job);
  await jobs.run(remindAppointment, job);
  const [mine, ...more] = await told(s.client, 'appointment_reminder');
  expect(more).toEqual([]);
  expect(await told(s.pro, 'appointment_reminder')).toHaveLength(1);

  // Cancelled just before the reminder leaves.
  await t.call('POST', `reservations/${late}/cancel`, s.pro, {});
  await jobs.run(pushNotification, { notificationId: mine ?? '' });
  await jobs.run(emailNotification, { notificationId: mine ?? '' });
  expect([pushed, mails]).toEqual([[], []]);
});

test('an appointment agreed at the last moment needs no reminder', async () => {
  setNow('2030-01-07T11:00:00Z');
  const s = await scene();
  const id = await s.book(MONDAY_16);
  await t.call('POST', `reservations/${id}/accept`, s.pro);
  expect(await planned(id, 'reservation.remind')).toEqual([]);
});

test('an unanswered request is pushed again, even once read, until it is answered', async () => {
  setNow('2030-01-02T10:00:00Z');
  const s = await scene();
  const id = await s.book(MONDAY_9);
  const [request] = await told(s.pro, 'appointment_requested');
  expect(await nudgesOf(request)).toEqual(['2030-01-02T11:00:00.000Z', '2030-01-02T13:00:00.000Z']);
  await t.call('PUT', `notifications/${request}/read`, s.pro);
  const nudge = { notificationId: request ?? '', isNudge: true };
  await jobs.run(pushNotification, nudge);
  expect(pushed).toEqual(['appointment_requested']);
  await t.call('POST', `reservations/${id}/accept`, s.pro);
  await jobs.run(pushNotification, nudge);
  expect(pushed).toHaveLength(1);
});

test('at night, nudges and the search wait for the morning if there is time', async () => {
  // 21:30 in Paris: an hour later is already night.
  setNow('2030-01-02T20:30:00Z');
  const s = await scene();
  const id = await s.book(MONDAY_9);
  const [request] = await told(s.pro, 'appointment_requested');
  const morning = '2030-01-03T06:00:00.000Z';
  expect(await nudgesOf(request)).toEqual([morning]);
  expect(await planned(id, 'search.open')).toEqual([morning]);

  // 03:00 for 09:00: waiting until 07:00 leaves no time to search.
  setNow('2030-01-07T02:00:00Z');
  const urgent = await scene();
  const soon = await urgent.book(MONDAY_9);
  expect(await planned(soon, 'search.open')).toEqual(['2030-01-07T02:00:00.000Z']);
});

test('an offer is mailed after ten minutes, only if it still waits and the address is confirmed', async () => {
  setNow('2030-01-02T10:00:00Z');
  const s = await scene();
  const [silent, quick] = [await s.neighbour(20.01), await s.neighbour(20.02)];
  const id = await s.book(MONDAY_9);
  await jobs.run(openSearch, { reservationId: id });
  await t.call('POST', `me/search-offers/${id}/accept`, quick);
  const [waiting] = await told(silent, 'offer_received');
  const [answered] = await told(quick, 'offer_received');
  const [plan] = await t.sql`SELECT start_after FROM pgboss.job
    WHERE name = 'notification.email' AND data->>'notificationId' = ${waiting ?? ''}`;
  expect(plan?.start_after.toISOString()).toBe('2030-01-02T10:10:00.000Z');
  const mail = async () => {
    for (const notificationId of [waiting ?? '', answered ?? '']) {
      await jobs.run(emailNotification, { notificationId });
    }
  };
  await mail();
  expect(mails).toEqual([]);
  await t.sql`UPDATE users SET email_verified = true WHERE id IN (${silent.userId}, ${quick.userId})`;
  await mail();
  expect(mails.map((one) => one.to)).toEqual([`${silent.userId}@example.com`]);
  expect(mails[0]?.text).not.toContain('Cleo');
});

test('the client hears of the first yes only, again if they do not look', async () => {
  setNow('2030-01-02T10:00:00Z');
  const s = await scene();
  const others = [await s.neighbour(20.01), await s.neighbour(20.02)];
  const id = await s.book(MONDAY_9);
  await jobs.run(openSearch, { reservationId: id });
  for (const other of others) await t.call('POST', `me/search-offers/${id}/accept`, other);
  const [yes, ...more] = await told(s.client, 'offer_accepted');
  expect(more).toEqual([]);
  expect(await nudgesOf(yes)).toEqual(['2030-01-02T10:10:00.000Z', '2030-01-02T10:20:00.000Z']);
  const nudge = { notificationId: yes ?? '', isNudge: true };
  await jobs.run(pushNotification, nudge);
  expect(pushed).toEqual(['offer_accepted']);
  // Nobody left to choose from.
  for (const other of others) await t.call('POST', `me/search-offers/${id}/decline`, other);
  await jobs.run(pushNotification, nudge);
  expect(pushed).toHaveLength(1);
});

test('a booking mail greets the person in their language; a failure hides the address', async () => {
  setNow('2030-01-02T10:00:00Z');
  const s = await scene();
  await t.sql`UPDATE user_profiles SET language = 'en', first_name = '<b>Pro' WHERE user_id = ${s.pro.userId}`;
  await s.book(MONDAY_9);
  const [request] = await told(s.pro, 'appointment_requested');
  const job = { notificationId: request ?? '' };
  await jobs.run(emailNotification, job);
  expect(mails[0]).toMatchObject({ subject: 'New appointment request' });
  expect(mails[0]?.text).toContain('Hello <b>Pro,');
  expect(mails[0]?.html).not.toContain('<b>');
  expect(mails[0]?.html).toContain('&#60;b&#62;Pro');
  vi.spyOn(t.app.get(Mailer), 'send').mockRejectedValueOnce(new Error('550 pro@example.com'));
  await expect(jobs.run(emailNotification, job)).rejects.not.toThrow('example.com');
});
