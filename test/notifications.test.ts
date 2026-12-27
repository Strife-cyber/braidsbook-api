import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { DB, type Db } from '../src/db/db.module.js';
import { notificationKind } from '../src/db/schema/index.js';
import { JobService } from '../src/jobs/jobs.service.js';
import { pushMessage } from '../src/messaging/chat-push.service.js';
import {
  NotificationService,
  pushNotification,
} from '../src/notifications/notification.service.js';
import { type NotificationKind, notificationText } from '../src/notifications/notification-text.js';
import { type Push, type PushResult, PushSender } from '../src/notifications/push-sender.js';
import { startChat } from './support/chat.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
type As = NonNullable<Parameters<typeof t.call>[2]>;
const sent: { token: string; push: Push }[] = [];
let answer: (token: string) => PushResult;

beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Told braids');
  vi.spyOn(t.app.get(PushSender), 'send').mockImplementation(async (token, push) => {
    const result = answer(token);
    sent.push({ token, push });
    return result;
  });
});
afterAll(() => t.stop());
beforeEach(() => {
  sent.length = 0;
  answer = () => 'sent';
});

const register = (as: As, pushToken: string = uuidv7(), deviceId: string = uuidv7()) =>
  t
    .call('PUT', 'me/devices', as, { deviceId, platform: 'android', pushToken })
    .then((res) => ({ status: res.statusCode, pushToken, deviceId }));
const run = (notificationId: string) =>
  t.app.get(JobService).run(pushNotification, { notificationId });

async function tell(as: As, kind: NotificationKind, reservationId: string): Promise<string> {
  await t.app
    .get<Db>(DB)
    .transaction((tx) => t.app.get(NotificationService).tell(tx, [as.userId], kind, reservationId));
  const [row] = await t.sql`SELECT id FROM notifications WHERE user_id = ${as.userId}
    ORDER BY id DESC LIMIT 1`;
  return row?.id;
}
const list = async (as: As, query = '') =>
  (await t.call('GET', `notifications${query}`, as)).json();

const facts = {
  clientName: 'Cleo',
  hairdresserName: 'Pro',
  hairstyle: 'Braids',
  startsAt: new Date('2030-01-07T23:30:00Z'),
  proposedStartsAt: null,
  timezone: 'Europe/Paris',
  isClient: true,
  isSalon: false,
  isPast: false,
  isUnanswered: false,
};
const newTime = new Date('2030-01-09T09:00:00Z');

test('every kind has a text in both languages, for both sides, without gaps', () => {
  const either = [true, false];
  const cases = either.flatMap((isClient) =>
    either.flatMap((isUnanswered) =>
      either.flatMap((isSalon) =>
        either.flatMap((isPast) =>
          [null, newTime].map((proposedStartsAt) => ({
            ...facts,
            isClient,
            isUnanswered,
            isSalon,
            isPast,
            proposedStartsAt,
          })),
        ),
      ),
    ),
  );
  for (const kind of notificationKind.enumValues) {
    for (const all of cases) {
      const [fr, en] = [notificationText(kind, 'fr', all), notificationText(kind, 'en', all)];
      expect(`${fr.title}${fr.body}${en.title}${en.body}`).not.toMatch(/undefined|null|NaN/);
      expect(fr).not.toEqual(en);
      expect(`${fr.body}${en.body}`).not.toContain('..');
    }
  }
  // Already Tuesday in Paris.
  expect(notificationText('appointment_accepted', 'fr', facts)).toEqual({
    title: 'Pro a dit oui !',
    body: 'Braids, mar. 8 janv. à 00:30. C’est réservé.',
  });
  // Whoever only got an offer must not learn who the client is.
  const offer = notificationText('offer_received', 'en', { ...facts, isClient: false });
  expect(`${offer.title}${offer.body}`).not.toContain('Cleo');
});

test('a text never says that somebody did what the salon can do for them', () => {
  const salon = { ...facts, isSalon: true, proposedStartsAt: newTime };
  expect(notificationText('appointment_accepted', 'en', salon).title).toBe(
    'You’re booked with Pro!',
  );
  expect(notificationText('reschedule_proposed', 'en', salon).title).toBe('A new time with Pro?');
  const pro = { ...salon, isClient: false };
  expect(notificationText('appointment_accepted', 'en', pro).title).toBe('It’s booked with Cleo!');
  // Only the client can answer.
  expect(notificationText('reschedule_proposed', 'fr', pro)).toEqual({
    title: 'Un autre horaire a été proposé à Cleo',
    body: 'Pour Braids : mer. 9 janv. à 10:00. On vous dit dès que Cleo répond.',
  });
  const own = notificationText('reschedule_proposed', 'en', { ...salon, isSalon: false });
  expect(own.title).toBe('Pro asks for a new time');
  expect(own.body.replace(/\s/g, ' ')).toBe(
    'Wed, Jan 9 at 10:00 am for Braids. Does that suit you?',
  );
});

test('a hairdresser the client replaced is not told they missed a request', () => {
  const replaced = { ...facts, isClient: false, isUnanswered: true };
  const text = notificationText('appointment_cancelled', 'en', replaced);
  expect(text.title).toBe('Cleo went with someone else');
  expect(text.body).not.toContain('account');
});

test('once the time is past, a text does not speak of it as still to come', () => {
  const pro = { ...facts, isClient: false };
  for (const kind of ['appointment_refused', 'appointment_cancelled'] as const) {
    expect(notificationText(kind, 'en', pro).body).toContain('free again');
    expect(notificationText(kind, 'en', { ...pro, isPast: true }).body).not.toContain('free');
  }
  expect(notificationText('appointment_reminder', 'en', facts).title).toBe(
    'Your appointment with Pro is coming up',
  );
  for (const isClient of [true, false]) {
    const past = notificationText('appointment_reminder', 'en', {
      ...facts,
      isClient,
      isPast: true,
    });
    expect(`${past.title}${past.body}`).not.toMatch(/coming up|going to/i);
  }
});

test('a push goes to every phone of the person, in their language', async () => {
  const c = await startChat(t, braids);
  await t.sql`UPDATE user_profiles SET language = 'en' WHERE user_id = ${c.client.userId}`;
  const phones = [await register(c.client), await register(c.client)];
  await register(c.pro);
  const id = await tell(c.client, 'appointment_accepted', c.reservationId);
  await run(id);
  expect(sent.map(({ token }) => token).toSorted()).toEqual(
    phones.map(({ pushToken }) => pushToken).toSorted(),
  );
  expect(sent[0]?.push).toMatchObject({
    title: 'Pro said yes!',
    data: { type: 'appointment_accepted', notificationId: id, reservationId: c.reservationId },
    tag: id,
  });
});

test('a push is saved with its notification, and not sent once it was read', async () => {
  const c = await startChat(t, braids);
  await register(c.client);
  const id = await tell(c.client, 'service_ended', c.reservationId);
  const jobs = await t.sql`SELECT 1 FROM pgboss.job
    WHERE name = 'notification.push' AND data->>'notificationId' = ${id}`;
  expect(jobs).toHaveLength(1);
  expect((await t.call('PUT', `notifications/${id}/read`, c.client)).statusCode).toBe(204);
  await run(id);
  await run(uuidv7());
  expect(sent).toEqual([]);
});

test('an offer that waited too long is not pushed any more', async () => {
  const c = await startChat(t, braids);
  await register(c.pro);
  const id = await tell(c.pro, 'offer_received', c.reservationId);
  await t.sql`UPDATE notifications SET created_at = now() - interval '1 hour' WHERE id = ${id}`;
  await run(id);
  expect(sent).toEqual([]);
});

test('dead phones are forgotten; a passing failure is tried again', async () => {
  const c = await startChat(t, braids);
  const [dead, busy] = [await register(c.client), await register(c.client)];
  const id = await tell(c.client, 'appointment_refused', c.reservationId);
  answer = (token) => {
    if (token === busy.pushToken) throw new Error('Firebase is busy');
    return 'dead_token';
  };
  await expect(run(id)).rejects.toThrow('Firebase is busy');
  const left = await t.sql`SELECT push_token FROM devices WHERE user_id = ${c.client.userId}`;
  expect(left.map((row) => row.push_token)).toEqual([busy.pushToken]);
  expect(dead.status).toBe(204);
  // Refused as invalid: neither tried again nor forgotten.
  answer = () => 'refused';
  await run(id);
  const kept = await t.sql`SELECT 1 FROM devices WHERE user_id = ${c.client.userId}`;
  expect(kept).toHaveLength(1);
});

test('a phone belongs to whoever signed in last, and leaves on sign-out', async () => {
  const c = await startChat(t, braids);
  const phone = await register(c.client, 'shared-token', 'shared-phone');
  await register(c.pro, 'shared-token', 'shared-phone');
  await register(c.pro, 'renewed-token', 'shared-phone');
  const owners = () =>
    t.sql`SELECT user_id, push_token FROM devices WHERE device_id = ${phone.deviceId}`;
  expect([...(await owners())]).toEqual([{ user_id: c.pro.userId, push_token: 'renewed-token' }]);
  await t.call('DELETE', `me/devices/${phone.deviceId}`, c.client);
  expect(await owners()).toHaveLength(1);
  expect((await t.call('DELETE', `me/devices/${phone.deviceId}`, c.pro)).statusCode).toBe(204);
  expect(await owners()).toHaveLength(0);
});

test('the list knows a booking at a salon, and one that is past', async () => {
  const c = await startChat(t, braids, true);
  await tell(c.client, 'appointment_accepted', c.reservationId);
  await tell(c.client, 'appointment_reminder', c.reservationId);
  const titles = async () =>
    (await list(c.client)).items.map((item: { title: string }) => item.title);
  expect(await titles()).toEqual([
    'Bientôt votre rendez-vous avec Pro',
    'C’est réservé avec Pro !',
  ]);
  await t.sql`UPDATE reservations SET starts_at = '2020-01-06T09:00:00Z' WHERE id = ${c.reservationId}`;
  expect((await titles())[0]).toBe('Votre rendez-vous avec Pro');
});

test('the list: newest first, read one, read all, delete one, delete all', async () => {
  const c = await startChat(t, braids);
  const ids: string[] = [];
  for (const kind of ['appointment_accepted', 'reschedule_proposed', 'service_ended'] as const) {
    ids.unshift(await tell(c.client, kind, c.reservationId));
  }
  const page = await list(c.client, '?limit=2');
  expect(page).toMatchObject({ total: 3, hasNext: true });
  expect(page.items.map((item: { id: string }) => item.id)).toEqual(ids.slice(0, 2));
  expect(page.items[0]).toMatchObject({ title: 'C’était comment avec Pro ?', readAt: null });
  const unread = async () =>
    (await t.call('GET', 'notifications/unread', c.client)).json().unreadCount;
  await t.call('PUT', `notifications/${ids[0]}/read`, c.client);
  expect(await unread()).toBe(2);
  await t.call('PUT', 'notifications/read', c.client);
  expect(await unread()).toBe(0);
  await t.call('DELETE', `notifications/${ids[0]}`, c.client);
  expect((await list(c.client)).total).toBe(2);
  await t.call('DELETE', 'notifications', c.client);
  expect((await list(c.client)).total).toBe(0);
});

test('a chat message is pushed to those who have not read it', async () => {
  const c = await startChat(t, braids, true);
  const [pro, owner] = [await register(c.pro), await register(c.owner)];
  await register(c.client);
  const message = await c.say(c.client, `${'é'.repeat(119)}👩🏾‍🦱 and more`);
  await t.call('PUT', `${c.url}/read`, c.owner, { lastMessageId: message.id });
  const jobs = t.app.get(JobService);
  await jobs.run(pushMessage, { messageId: message.id });
  expect(sent.map(({ token }) => token)).toEqual([pro.pushToken]);
  expect(sent[0]?.push).toMatchObject({
    title: 'Cleo',
    data: { type: 'chat_message', conversationId: c.id, messageId: message.id },
    tag: c.id,
  });
  expect(sent[0]?.push.body).toMatch(/^é{119}👩…$/u);
  expect(owner.status).toBe(204);
  await t.call('DELETE', `chat/messages/${message.id}`, c.client);
  sent.length = 0;
  await jobs.run(pushMessage, { messageId: message.id });
  expect(sent).toEqual([]);
});

test('the picture is the hairstyle, or the face of whoever writes', async () => {
  const pictured = await t.fixtures.hairstyle('Pictured braids');
  const c = await startChat(t, pictured);
  await register(c.pro);
  const id = await tell(c.pro, 'appointment_requested', c.reservationId);
  expect((await list(c.pro)).items[0].imageUrl).toBeNull();
  const [webp, jpeg, face] = [
    await t.fixtures.file(),
    await t.fixtures.file(`test/${uuidv7()}.jpg`, 'image/jpeg'),
    await t.fixtures.file(),
  ];
  for (const file of [webp, jpeg]) {
    await t.sql`INSERT INTO hairstyle_images (hairstyle_id, file_id) VALUES (${pictured}, ${file.id})`;
  }
  await t.sql`UPDATE user_profiles SET avatar_file_id = ${face.id} WHERE user_id = ${c.client.userId}`;
  await t.sql`UPDATE reservations SET status = 'pending' WHERE id = ${c.reservationId}`;
  await run(id);
  const message = await c.say(c.client, 'Hello');
  await t.app.get(JobService).run(pushMessage, { messageId: message.id });
  expect(sent.map(({ push }) => push.imageUrl)).toEqual([jpeg.url, face.url]);
});

test('other people’s notifications, visitors and wrong input are refused', async () => {
  const [c, other] = [await startChat(t, braids), await startChat(t, braids)];
  const id = await tell(c.client, 'appointment_accepted', c.reservationId);
  expect((await t.call('PUT', `notifications/${id}/read`, other.client)).statusCode).toBe(404);
  expect((await t.call('DELETE', `notifications/${id}`, other.client)).statusCode).toBe(404);
  expect((await list(other.client)).total).toBe(0);
  expect((await t.call('GET', 'notifications')).statusCode).toBe(401);
  const admin = { userId: uuidv7(), role: 'admin' } as const;
  expect((await t.call('GET', 'notifications', admin)).statusCode).toBe(403);
  const bad = { deviceId: 'x', platform: 'fridge', pushToken: 'y' };
  expect((await t.call('PUT', 'me/devices', c.client, bad)).statusCode).toBe(422);
});
