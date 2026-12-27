import 'reflect-metadata';
import { createTransport } from 'nodemailer';
import { expect, test, vi } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { SmtpMailer } from '../src/mail/mailer.js';

const transport = vi.hoisted(() => ({ sendMail: vi.fn(), close: vi.fn() }));
vi.mock('nodemailer', () => ({ createTransport: vi.fn(() => transport) }));

test('a mail server that does not answer is given up within seconds, and left at shutdown', () => {
  const mailer = new SmtpMailer({ ...loadEnv(), SMTP_HOST: 'smtp.example.com' });
  const options = vi.mocked(createTransport).mock.calls[0]?.[0] as Record<string, number>;
  for (const name of ['connectionTimeout', 'greetingTimeout', 'socketTimeout']) {
    expect(options[name], name).toBeLessThanOrEqual(20_000);
  }
  mailer.onApplicationShutdown();
  expect(transport.close).toHaveBeenCalledOnce();
});
