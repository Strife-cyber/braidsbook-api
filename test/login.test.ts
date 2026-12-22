import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import bcrypt from 'bcryptjs';
import postgres from 'postgres';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from '../src/app.js';
import { AccessTokenService } from '../src/auth/access-token.service.js';

let app: NestFastifyApplication;
let sql: postgres.Sql;
let ipCounter = 0;

const password = 'correct horse battery';

const call = (url: string, payload: unknown, headers: Record<string, string> = {}) =>
  app.inject({
    method: 'POST',
    url: `/api/v2/auth/${url}`,
    payload: payload as object,
    headers,
    remoteAddress: `10.1.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`,
  });

async function newClient(language: 'fr' | 'en' = 'fr') {
  const email = `${uuidv7()}@example.com`;
  const res = await call('register/client', {
    email,
    password,
    firstName: 'Awa',
    lastName: 'Ndiaye',
    phone: '+237600000001',
    countryCode: 'CM',
    language,
  });
  expect(res.statusCode).toBe(201);
  return { email, id: res.json().user.id as string };
}

beforeAll(async () => {
  app = await createApp(false);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  sql = postgres(process.env.DATABASE_URL as string, { max: 1, onnotice: () => {} });
});

afterAll(async () => {
  await sql.end();
  await app.close();
});

test('a user signs in with email and password and gets a working session', async () => {
  const { email, id } = await newClient('en');
  const res = await call('login', { email: email.toUpperCase(), password });
  expect(res.statusCode).toBe(200);
  const body = res.json();
  expect(body.user).toMatchObject({ id, email, role: 'client', adminLevel: null, language: 'en' });
  const claims = await app.get(AccessTokenService).verify(body.accessToken);
  expect(claims).toEqual({ userId: id, role: 'client', adminLevel: null, language: 'en' });
});

test('wrong password and unknown email give the same problem', async () => {
  const { email } = await newClient();
  const wrong = await call('login', { email, password: 'not the password' });
  const unknown = await call('login', { email: `${uuidv7()}@example.com`, password });
  expect(wrong.statusCode).toBe(401);
  expect(unknown.statusCode).toBe(401);
  expect(wrong.json().code).toBe('auth.invalid_credentials');
  expect(unknown.json().code).toBe('auth.invalid_credentials');
  expect(wrong.json().detail).toBe(unknown.json().detail);
});

test('a user without a password (social account) cannot sign in with one', async () => {
  const id = uuidv7();
  const email = `${id}@example.com`;
  await sql`INSERT INTO users (id, email, role_id) VALUES (${id}, ${email}, 1)`;
  await sql`INSERT INTO user_profiles (user_id, first_name, last_name, phone, country_code, language)
    VALUES (${id}, 'S', 'O', '+237600000002', 'CM', 'fr')`;
  const res = await call('login', { email, password });
  expect(res.json().code).toBe('auth.invalid_credentials');
});

test('blocked and suspended accounts get their own codes, only after a correct password', async () => {
  const blocked = await newClient();
  await sql`UPDATE users SET status = 'blocked' WHERE id = ${blocked.id}`;
  expect((await call('login', { email: blocked.email, password })).json().code).toBe(
    'auth.account_blocked',
  );
  expect((await call('login', { email: blocked.email, password: 'nope' })).json().code).toBe(
    'auth.invalid_credentials',
  );

  const suspended = await newClient();
  await sql`UPDATE users SET status = 'suspended', suspended_until = now() + interval '1 day'
    WHERE id = ${suspended.id}`;
  expect((await call('login', { email: suspended.email, password })).json().code).toBe(
    'auth.account_suspended',
  );
  await sql`UPDATE users SET suspended_until = now() - interval '1 day' WHERE id = ${suspended.id}`;
  expect((await call('login', { email: suspended.email, password })).statusCode).toBe(200);
});

test('invalid input is a validation problem', async () => {
  const res = await call('login', { email: 'nope' });
  expect(res.statusCode).toBe(422);
  expect(res.json().code).toBe('common.validation_failed');
});

test('repeated failures on one email are limited whatever the IP', async () => {
  const { email } = await newClient();
  const codes: string[] = [];
  for (let i = 0; i < 7; i++) {
    codes.push((await call('login', { email, password: 'wrong' })).json().code);
  }
  expect(codes).toContain('common.too_many_requests');
  // Even the right password is refused while the window is full.
  expect((await call('login', { email, password })).statusCode).toBe(429);
});

test('a password imported as bcrypt works and is stored again as argon2', async () => {
  const { email, id } = await newClient();
  const old = await bcrypt.hash(password, 4);
  await sql`UPDATE users SET password_hash = ${old} WHERE id = ${id}`;
  const stored = async () =>
    (await sql`SELECT password_hash FROM users WHERE id = ${id}`)[0]?.password_hash as string;

  expect((await call('login', { email, password: 'wrong password' })).statusCode).toBe(401);
  expect(await stored()).toBe(old);
  expect((await call('login', { email, password })).statusCode).toBe(200);
  expect(await stored()).toMatch(/^\$argon2id\$/);
  expect((await call('login', { email, password })).statusCode).toBe(200);
});
