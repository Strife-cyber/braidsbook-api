import 'reflect-metadata';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { JobService } from '../src/jobs/jobs.service.js';
import { Mailer, type MailMessage } from '../src/mail/mailer.js';
import { FALLBACK_LIMITS } from '../src/rate-limit/rate-limit.policies.js';
import { contactAddress } from '../src/website/contact.contracts.js';
import { emailContact } from '../src/website/contact.service.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
const sent: MailMessage[] = [];
beforeAll(async () => {
  t = await startTestApp();
  vi.spyOn(t.app.get(Mailer), 'send').mockImplementation(async (mail) => {
    sent.push(mail);
  });
});
afterAll(() => t.stop());

const message = {
  name: 'Cleo <b>One</b>',
  email: 'cleo@example.com',
  subject: 'A question',
  message: 'First line\nSecond line',
};
const send = (body: object) => t.call('POST', 'contact', undefined, body);
const setAddress = async (value: string | null) => {
  const root = { userId: await t.fixtures.user('super_admin'), role: 'super_admin' } as const;
  return t.call('PUT', `admin/settings/${contactAddress.key}`, root, { value });
};
const queued = async () =>
  t.sql`SELECT data FROM pgboss.job WHERE name = ${emailContact.name} ORDER BY created_on`;

test('a message is refused until it has somewhere to go, then mailed', async () => {
  const refused = await send(message);
  expect(refused.statusCode).toBe(503);
  expect(refused.json().code).toBe('contact.unavailable');
  expect((await setAddress('not an address')).statusCode).toBe(422);
  expect((await setAddress('team@example.com')).statusCode).toBe(200);

  expect((await send(message)).statusCode).toBe(204);
  const jobs = await queued();
  expect(jobs).toHaveLength(1);
  expect(jobs[0]?.data).toEqual(message);
  await t.app.get(JobService).run(emailContact, message);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    to: 'team@example.com',
    replyTo: 'cleo@example.com',
    subject: '[Contact] A question',
  });
  expect(sent[0]?.text).toContain('First line\nSecond line');
  expect(sent[0]?.html).toContain('First line<br>Second line');
  expect(sent[0]?.html).not.toContain('<b>');
});

test('a failure of the mail server never shows an address', async () => {
  vi.spyOn(t.app.get(Mailer), 'send').mockRejectedValueOnce(new Error('550 team@example.com'));
  await expect(t.app.get(JobService).run(emailContact, message)).rejects.toThrow(
    'The contact mail was not sent',
  );
});

test('refuses incomplete messages and too many of them', async () => {
  for (const bad of [
    { email: 'nope' },
    { message: ' ' },
    { subject: 'Two\nlines' },
    { name: '' },
    { message: 'x'.repeat(5001) },
  ]) {
    expect((await send({ ...message, ...bad })).statusCode).toBe(422);
  }
  const fromOnePlace = () =>
    t.app.inject({
      method: 'POST',
      url: '/api/v2/contact',
      payload: message,
      remoteAddress: '10.99.0.1',
    });
  for (let i = 0; i < FALLBACK_LIMITS.contact.limit; i++) {
    expect((await fromOnePlace()).statusCode).toBe(204);
  }
  expect((await fromOnePlace()).statusCode).toBe(429);
});
