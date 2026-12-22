import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { expireReservation } from '../src/booking/reservation-jobs.js';
import { Clock } from '../src/common/clock/clock.js';
import { JobService } from '../src/jobs/jobs.service.js';
import { Mailer, type MailMessage } from '../src/mail/mailer.js';
import { sendNotice } from '../src/notifications/account-notice.service.js';
import { MISSING, type Notice, noticeText } from '../src/notifications/account-notice-text.js';
import { MODERATION_KINDS } from '../src/notifications/moderation-notice-text.js';
import { ORDER_KINDS } from '../src/notifications/order-notice-text.js';
import { type Push, PushSender } from '../src/notifications/push-sender.js';
import { SALON_KINDS } from '../src/notifications/salon-notice-text.js';
import { SERVICE_KINDS } from '../src/notifications/service-notice-text.js';
import { TIME_OFF_KINDS } from '../src/notifications/time-off-notice-text.js';
import { remindProfiles } from '../src/professionals/profile-reminder.service.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let jobs: JobService;
const pushes: Push[] = [];
const mails: MailMessage[] = [];

beforeAll(async () => {
  t = await startTestApp();
  jobs = t.app.get(JobService);
  vi.spyOn(t.app.get(PushSender), 'send').mockImplementation(async (_token, push) => {
    pushes.push(push);
    return 'sent';
  });
  vi.spyOn(t.app.get(Mailer), 'send').mockImplementation(async (mail) => {
    mails.push(mail);
  });
});
afterAll(() => t.stop());
beforeEach(() => {
  pushes.length = 0;
  mails.length = 0;
});

const setNow = (iso: string) => vi.spyOn(t.app.get(Clock), 'now').mockReturnValue(new Date(iso));
const planned = async (userId: string) =>
  (
    await t.sql`SELECT data, start_after FROM pgboss.job
      WHERE name = 'account.notice' AND data->>'userId' = ${userId} ORDER BY id`
  ).map((row) => ({ ...row.data, at: row.start_after as Date }));
const phone = (userId: string) =>
  t.sql`INSERT INTO devices (user_id, device_id, platform, push_token)
    VALUES (${userId}, ${uuidv7()}, 'android', ${uuidv7()})`;

test('every notice has a text in both languages', () => {
  const notices: Notice[] = [
    { kind: 'welcome', role: 'client' },
    { kind: 'welcome', role: 'hairdresser' },
    { kind: 'welcome', role: 'salon_owner' },
    { kind: 'account_suspended', days: 7 },
    { kind: 'account_reactivated' },
    { kind: 'profile_incomplete', missing: [...MISSING] },
    ...SERVICE_KINDS.map((kind) => ({ kind, name: 'Awa', service: 'Twist', reason: 'Why' })),
    ...TIME_OFF_KINDS.map((kind) => ({
      kind,
      name: 'Chez Awa',
      fromDate: '2030-01-30',
      toDate: '2030-02-02',
      reason: '',
    })),
    ...MODERATION_KINDS.flatMap((kind) =>
      [7, null].map((days) => ({ kind, name: 'Chez Awa', reason: 'Why', days })),
    ),
    ...ORDER_KINDS.flatMap((kind) =>
      [true, false].map((isDelivery) => ({
        kind,
        orderId: uuidv7(),
        name: 'Awa',
        count: 2,
        total: { amount: 2500, currency: 'EUR' as const },
        isDelivery,
        reason: '',
        imageUrl: null,
      })),
    ),
    ...SALON_KINDS.map((kind) => ({ kind, name: 'Chez Awa' })),
  ];
  for (const notice of notices) {
    const [fr, en] = [noticeText(notice, 'fr'), noticeText(notice, 'en')];
    expect(`${fr.title}${fr.body}${en.title}${en.body}`).not.toMatch(/undefined|null/);
    expect(fr).not.toEqual(en);
  }
  const some: Notice = { kind: 'profile_incomplete', missing: ['picture', 'hours'] };
  expect(noticeText(some, 'fr').body).toContain('une photo de profil et vos horaires');
});

test('whoever registers is welcomed by push and mail, two minutes later', async () => {
  const res = await t.call('POST', 'auth/register/client', undefined, {
    email: `${uuidv7()}@example.com`,
    password: 'correct horse battery',
    firstName: 'Awa',
    lastName: 'Ndiaye',
    phone: '+33612345678',
    countryCode: 'FR',
    language: 'en',
  });
  expect(res.statusCode).toBe(201);
  const { id } = res.json().user;
  const plans = await planned(id);
  expect(plans.map((plan) => plan.channel).toSorted()).toEqual(['email', 'push']);
  expect(((plans[0]?.at.getTime() ?? 0) - Date.now()) / 60_000).toBeCloseTo(2, 0);
  await phone(id);
  mails.length = 0;
  for (const { at: _, ...plan } of plans) await jobs.run(sendNotice, plan);
  expect(pushes).toMatchObject([{ title: 'Welcome to Braidsbook', data: { type: 'welcome' } }]);
  expect(mails.map((mail) => mail.subject)).toEqual(['Welcome to Braidsbook']);
});

test('a suspension is announced, and its end unless it was changed', async () => {
  const braids = await t.fixtures.hairstyle('Noticed braids');
  const pro = await t.fixtures.hairdresser();
  const clientId = await t.fixtures.user('client');
  await phone(pro.id);
  const booking = { clientId, hairdresserId: pro.id, hairstyleId: braids, placeId: pro.placeId };
  for (const day of [1, 2, 3]) {
    const startsAt = `2025-02-0${day}T08:00:00Z`;
    const id = await t.fixtures.booking({ ...booking, startsAt, status: 'pending' });
    await jobs.run(expireReservation, { reservationId: id });
  }
  const plans = await planned(pro.id);
  const push = (kind: string) => {
    const { at, ...plan } = plans.find((p) => p.channel === 'push' && p.notice.kind === kind);
    return { at: at as Date, plan };
  };
  const [start, end] = [push('account_suspended'), push('account_reactivated')];
  expect((end.at.getTime() - Date.now()) / 86_400_000).toBeCloseTo(7, 1);
  await jobs.run(sendNotice, start.plan);
  // Too early: the suspension still runs.
  await jobs.run(sendNotice, end.plan);
  expect(pushes.map((one) => one.data.type)).toEqual(['account_suspended']);
  await t.sql`UPDATE users SET suspended_until = '2020-01-01' WHERE id = ${pro.id}`;
  await jobs.run(sendNotice, end.plan);
  expect(pushes.at(-1)?.data.type).toBe('account_reactivated');
  // Lifted, or blocked for another reason.
  for (const status of ['active', 'blocked']) {
    await t.sql`UPDATE users SET status = ${status} WHERE id = ${pro.id}`;
    await jobs.run(sendNotice, end.plan);
  }
  expect(pushes).toHaveLength(2);
});

test('incomplete profiles are reminded every three weeks, five times at most', async () => {
  // In the year 2000, so the hairdressers of the other tests are too new to be looked at.
  const createdAt = '2000-01-01';
  const pro = await t.fixtures.hairdresser({ createdAt });
  const recent = await t.fixtures.hairdresser({ createdAt: '2000-02-06' });
  const member = await t.fixtures.hairdresser({ createdAt });
  await t.fixtures.member((await t.fixtures.salon()).id, member.id);
  const sweep = async (iso: string) => {
    setNow(iso);
    await jobs.run(remindProfiles, {});
    return (await planned(pro.id)).filter((plan) => plan.channel === 'email').length;
  };
  expect(await sweep('2000-02-07T09:00:00Z')).toBe(1);
  expect((await planned(pro.id))[0].notice).toEqual({
    kind: 'profile_incomplete',
    missing: ['picture', 'services', 'gallery'],
  });
  expect([await planned(recent.id), await planned(member.id)]).toEqual([[], []]);
  expect(await sweep('2000-02-07T09:00:00Z')).toBe(1);
  expect(await sweep('2000-02-21T09:00:00Z')).toBe(1);
  expect(await sweep('2000-02-28T09:00:00Z')).toBe(2);
  for (const month of ['04', '05', '06', '07', '08']) await sweep(`2000-${month}-03T09:00:00Z`);
  expect(await sweep('2000-09-04T09:00:00Z')).toBe(5);

  // Complete, so the count starts again.
  const file = await t.fixtures.file();
  await t.fixtures.service(pro.id, await t.fixtures.hairstyle('Profile braids'));
  await t.sql`UPDATE user_profiles SET avatar_file_id = ${file.id} WHERE user_id = ${pro.id}`;
  await t.sql`INSERT INTO hairdresser_photos (hairdresser_id, file_id) VALUES (${pro.id}, ${file.id})`;
  expect(await sweep('2000-10-02T09:00:00Z')).toBe(5);
  await t.sql`DELETE FROM hairdresser_photos WHERE hairdresser_id = ${pro.id}`;
  expect(await sweep('2000-10-09T09:00:00Z')).toBe(6);
});

test('the news of an order shows its product, amount and reason, and opens the order', async () => {
  const userId = await t.fixtures.user('client');
  await phone(userId);
  const orderId = uuidv7();
  const notice: Notice = {
    kind: 'order_cancelled',
    orderId,
    name: 'Chez Awa',
    count: 2,
    total: { amount: 2500, currency: 'EUR' },
    isDelivery: false,
    reason: 'Rupture',
    imageUrl: 'https://example.com/shea.webp',
  };
  for (const channel of ['push', 'email'] as const) {
    await jobs.run(sendNotice, { userId, channel, notice });
  }
  expect(pushes[0]).toMatchObject({
    title: 'Chez Awa a annulé votre commande',
    body: expect.stringMatching(/^« Rupture » 2 articles, 25,00\s€\.$/),
    imageUrl: notice.imageUrl,
    data: { type: 'order_cancelled', orderId },
    tag: orderId,
  });
  expect(mails[0]?.html).toContain('shea.webp');
});
