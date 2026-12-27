import 'reflect-metadata';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import postgres from 'postgres';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { API_PREFIX } from '../src/app.js';
import { AppModule } from '../src/app.module.js';
import { Clock, FixedClock } from '../src/common/clock/clock.js';
import { VerificationCodesService } from '../src/identity/verification-codes.service.js';
import { InMemoryMailer, Mailer } from '../src/mail/mailer.js';

const mailer = new InMemoryMailer();
const clock = new FixedClock(new Date());
let app: NestFastifyApplication;
let sql: postgres.Sql;
let ipCounter = 0;

const send = (method: 'GET' | 'POST', url: string, payload?: unknown, token?: string) =>
  app.inject({
    method,
    url: `/api/v2/auth/${url}`,
    ...(payload === undefined ? {} : { payload: payload as object }),
    headers: token ? { authorization: `Bearer ${token}` } : {},
    remoteAddress: `10.4.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`,
  });

const password = 'correct horse battery';

async function newUser(language: 'fr' | 'en' = 'fr') {
  const email = `${uuidv7()}@example.com`;
  const res = await send('POST', 'register/client', {
    email,
    password,
    firstName: 'Awa',
    lastName: 'Ndiaye',
    phone: '+237600000005',
    countryCode: 'CM',
    language,
  });
  const body = res.json();
  return {
    email,
    id: body.user.id as string,
    token: body.accessToken as string,
    refresh: body.refreshToken as string,
  };
}

const codeOf = (email: string): string => {
  const match = mailer.lastTo(email)?.text.match(/\b(\d{6})\b/);
  if (!match?.[1]) throw new Error('no code in the last mail');
  return match[1];
};

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Mailer)
    .useValue(mailer)
    .overrideProvider(Clock)
    .useValue(clock)
    .compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  app.setGlobalPrefix(API_PREFIX);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  sql = postgres(process.env.DATABASE_URL as string, { max: 1, onnotice: () => {} });
});

afterAll(async () => {
  await sql.end();
  await app.close();
});

test('registering sends a confirmation code in the profile language, and the code verifies the email', async () => {
  const user = await newUser('en');
  expect(mailer.lastTo(user.email)?.subject).toBe('Confirm your email address');
  expect((await send('GET', 'me/verification', undefined, user.token)).json()).toEqual({
    emailVerified: false,
  });

  const wrong = await send('POST', 'email-verification/verify', { code: '000000' }, user.token);
  expect(wrong.statusCode).toBe(422);
  expect(wrong.json().code).toBe('auth.verification_code_invalid');

  const ok = await send(
    'POST',
    'email-verification/verify',
    { code: codeOf(user.email) },
    user.token,
  );
  expect(ok.statusCode).toBe(204);
  expect((await send('GET', 'me/verification', undefined, user.token)).json().emailVerified).toBe(
    true,
  );

  const again = await send('POST', 'email-verification/request', undefined, user.token);
  expect(again.statusCode).toBe(409);
  expect(again.json().code).toBe('auth.email_already_verified');
});

test('a French user gets a French mail', async () => {
  const user = await newUser('fr');
  expect(mailer.lastTo(user.email)?.subject).toBe('Confirmez votre adresse e-mail');
});

test('verification needs a signed-in user and a 6-digit code', async () => {
  expect((await send('POST', 'email-verification/verify', { code: '123456' })).statusCode).toBe(
    401,
  );
  const user = await newUser();
  const bad = await send('POST', 'email-verification/verify', { code: 'abc' }, user.token);
  expect(bad.statusCode).toBe(422);
  expect(bad.json().code).toBe('common.validation_failed');
});

test('a new code replaces the old one', async () => {
  const user = await newUser();
  const first = codeOf(user.email);
  mailer.sent.length = 0;
  await send('POST', 'email-verification/request', undefined, user.token);
  const second = codeOf(user.email);
  if (first !== second) {
    const old = await send('POST', 'email-verification/verify', { code: first }, user.token);
    expect(old.statusCode).toBe(422);
  }
  expect(
    (await send('POST', 'email-verification/verify', { code: second }, user.token)).statusCode,
  ).toBe(204);
});

test('five wrong attempts burn the code, even if the right one comes next', async () => {
  // Called on the service: over HTTP the per-user rate limit would stop us first.
  const codes = app.get(VerificationCodesService);
  const user = await newUser();
  const right = await codes.issue(user.id, 'email_confirmation');
  const wrong = right === '111111' ? '222222' : '111111';
  for (let i = 0; i < 5; i++) {
    expect(await codes.consume(user.id, 'email_confirmation', wrong)).toBe(false);
  }
  expect(await codes.consume(user.id, 'email_confirmation', right)).toBe(false);
});

test('a code works once', async () => {
  const codes = app.get(VerificationCodesService);
  const user = await newUser();
  const code = await codes.issue(user.id, 'password_reset');
  expect(await codes.consume(user.id, 'password_reset', code)).toBe(true);
  expect(await codes.consume(user.id, 'password_reset', code)).toBe(false);
});

test('a code used several times at once works once', async () => {
  const codes = app.get(VerificationCodesService);
  const user = await newUser();
  for (let round = 0; round < 10; round++) {
    const code = await codes.issue(user.id, 'password_reset');
    const answers = await Promise.all(
      [1, 2, 3, 4].map(() => codes.consume(user.id, 'password_reset', code)),
    );
    expect(answers.filter(Boolean)).toHaveLength(1);
  }
});

test('a suspended or blocked account cannot reset its password until it is back', async () => {
  const user = await newUser();
  const set = (status: string, until: string | null) =>
    sql`UPDATE users SET status = ${status}, suspended_until = ${until} WHERE id = ${user.id}`;
  const request = () => send('POST', 'password-reset/request', { email: user.email });
  const newPassword = 'a brand new password';
  const confirm = (code: string) =>
    send('POST', 'password-reset/confirm', { email: user.email, code, newPassword });
  await request();
  const code = codeOf(user.email);
  mailer.sent.length = 0;

  await set('suspended', '2099-01-01');
  // The same answer as for anyone, but no mail.
  expect((await request()).statusCode).toBe(204);
  expect(mailer.sent).toHaveLength(0);
  expect((await confirm(code)).json().code).toBe('auth.account_suspended');
  await set('blocked', null);
  expect((await request()).statusCode).toBe(204);
  expect(mailer.sent).toHaveLength(0);

  // A suspension ends by itself.
  await set('suspended', '2020-01-01');
  expect((await send('POST', 'login', { email: user.email, password })).statusCode).toBe(200);
  await request();
  expect((await confirm(codeOf(user.email))).statusCode).toBe(204);
});

test('an expired code is refused', async () => {
  const user = await newUser();
  const code = codeOf(user.email);
  clock.advance(31 * 60_000);
  try {
    // The access token expires too, so sign in again with the same clock.
    const login = await send('POST', 'login', { email: user.email, password });
    const res = await send('POST', 'email-verification/verify', { code }, login.json().accessToken);
    expect(res.statusCode).toBe(422);
  } finally {
    clock.setNow(new Date());
  }
});

test('password reset: unknown email gets no mail but the same answer', async () => {
  mailer.sent.length = 0;
  const res = await send('POST', 'password-reset/request', { email: `${uuidv7()}@example.com` });
  expect(res.statusCode).toBe(204);
  expect(mailer.sent).toHaveLength(0);
});

test('password reset sets the new password and ends every session', async () => {
  const user = await newUser();
  mailer.sent.length = 0;
  expect((await send('POST', 'password-reset/request', { email: user.email })).statusCode).toBe(
    204,
  );
  expect(mailer.lastTo(user.email)?.subject).toBe('Réinitialisation de votre mot de passe');
  const code = codeOf(user.email);

  const wrong = await send('POST', 'password-reset/confirm', {
    email: user.email,
    code: code === '111111' ? '222222' : '111111',
    newPassword: 'a brand new password',
  });
  expect(wrong.json().code).toBe('auth.verification_code_invalid');

  const weak = await send('POST', 'password-reset/confirm', {
    email: user.email,
    code,
    newPassword: 'short',
  });
  expect(weak.statusCode).toBe(422);

  const ok = await send('POST', 'password-reset/confirm', {
    email: user.email,
    code,
    newPassword: 'a brand new password',
  });
  expect(ok.statusCode).toBe(204);

  expect((await send('POST', 'login', { email: user.email, password })).statusCode).toBe(401);
  expect(
    (await send('POST', 'login', { email: user.email, password: 'a brand new password' }))
      .statusCode,
  ).toBe(200);
  expect((await send('POST', 'refresh', { refreshToken: user.refresh })).statusCode).toBe(401);

  const reused = await send('POST', 'password-reset/confirm', {
    email: user.email,
    code,
    newPassword: 'another password again',
  });
  expect(reused.statusCode).toBe(422);
});

test('confirming a reset for an unknown email looks like a wrong code', async () => {
  const res = await send('POST', 'password-reset/confirm', {
    email: `${uuidv7()}@example.com`,
    code: '123456',
    newPassword: 'a brand new password',
  });
  expect(res.statusCode).toBe(422);
  expect(res.json().code).toBe('auth.verification_code_invalid');
});
