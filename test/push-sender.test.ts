import { beforeEach, expect, test, vi } from 'vitest';
import { FixedClock } from '../src/common/clock/clock.js';
import type { FirebaseApp } from '../src/firebase/firebase-app.js';
import { FirebasePushSender, type Push } from '../src/notifications/push-sender.js';

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('firebase-admin/messaging', () => ({ getMessaging: () => ({ send }) }));

const firebase = { get: () => ({}) } as unknown as FirebaseApp;
const sender = new FirebasePushSender(firebase, new FixedClock(new Date('2030-01-01T00:00:00Z')));
const push: Push = {
  title: 'Title',
  body: 'Body',
  imageUrl: 'https://files.example.com/braids.jpg',
  data: { type: 'appointment_requested' },
  tag: 'tag',
  ttlSeconds: 60,
};
beforeEach(() => send.mockReset());

test('a push carries its picture for both kinds of phone', async () => {
  expect(await sender.send('token', push)).toBe('sent');
  const { imageUrl } = push;
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({
      token: 'token',
      notification: { title: 'Title', body: 'Body', imageUrl },
      android: expect.objectContaining({
        ttl: 60_000,
        notification: expect.objectContaining({ channelId: 'basic_channel' }),
      }),
      apns: expect.objectContaining({
        headers: { 'apns-collapse-id': 'tag', 'apns-expiration': '1893456060' },
        payload: {
          aps: expect.objectContaining({ mutableContent: true, category: 'appointment_requested' }),
        },
        fcmOptions: { imageUrl },
      }),
    }),
  );
});

test('a picture phones would refuse is left out', async () => {
  for (const imageUrl of [null, 'http://files.example.com/a.jpg']) {
    await sender.send('token', { ...push, imageUrl });
    expect(send.mock.lastCall?.[0].notification).toEqual({ title: 'Title', body: 'Body' });
  }
});

test('a phone that is gone is reported, another failure is thrown', async () => {
  const code = 'messaging/registration-token-not-registered';
  send.mockRejectedValueOnce(Object.assign(new Error('gone'), { code }));
  expect(await sender.send('token', push)).toBe('dead_token');
  const invalid = Object.assign(new Error('bad'), { code: 'messaging/invalid-argument' });
  send.mockRejectedValueOnce(invalid);
  expect(await sender.send('token', push)).toBe('refused');
  send.mockRejectedValueOnce(new Error('busy'));
  await expect(sender.send('token', push)).rejects.toThrow('busy');
});
