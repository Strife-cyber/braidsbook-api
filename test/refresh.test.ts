import 'reflect-metadata';
import { createHash } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import postgres from 'postgres';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { RefreshTokenService } from '../src/auth/refresh-token.service.js';
import { Clock } from '../src/common/clock/clock.js';
import { removeExpiredSessions } from '../src/identity/session-cleanup.service.js';
import { JobService } from '../src/jobs/jobs.service.js';

let app: NestFastifyApplication;
let sql: postgres.Sql;
let ipCounter = 0;

const send = (url: string, payload: unknown, token?: string) =>
  app.inject({
    method: 'POST',
    url: `/api/v2/auth/${url}`,
    payload: payload as object,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    remoteAddress: `10.2.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`,
  });

async function newSession() {
  const res = await send('register/client', {
    email: `${uuidv7()}@example.com`,
    password: 'correct horse battery',
    firstName: 'Awa',
    lastName: 'Ndiaye',
    phone: '+237600000003',
    countryCode: 'CM',
    language: 'fr',
  });
  return res.json() as {
    user: { id: string };
    accessToken: string;
    refreshToken: string;
  };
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

test('refresh rotates the token and returns a new session', async () => {
  const session = await newSession();
  const res = await send('refresh', { refreshToken: session.refreshToken });
  expect(res.statusCode).toBe(200);
  const next = res.json();
  expect(next.user.id).toBe(session.user.id);
  expect(next.refreshToken).not.toBe(session.refreshToken);
  const again = await send('refresh', { refreshToken: next.refreshToken });
  expect(again.statusCode).toBe(200);
});

test('an old or unknown refresh token is auth.unauthenticated', async () => {
  const session = await newSession();
  await send('refresh', { refreshToken: session.refreshToken });
  const old = await send('refresh', { refreshToken: session.refreshToken });
  expect(old.statusCode).toBe(401);
  expect(old.json().code).toBe('auth.unauthenticated');
  const unknown = await send('refresh', { refreshToken: 'x'.repeat(43) });
  expect(unknown.statusCode).toBe(401);
});

test('an old refresh token used again later ends the session: one of the two is a thief', async () => {
  const session = await newSession();
  const other = await newSession();
  const renew = async (refreshToken: string) => send('refresh', { refreshToken });
  const second = (await renew(session.refreshToken)).json().refreshToken as string;
  // The app may send the same token twice at once; that ends nothing.
  expect((await renew(session.refreshToken)).statusCode).toBe(401);
  const third = (await renew(second)).json().refreshToken as string;
  expect(third).toEqual(expect.any(String));

  const now = vi.spyOn(app.get(Clock), 'now').mockReturnValue(new Date(Date.now() + 60_000));
  try {
    expect((await renew(session.refreshToken)).statusCode).toBe(401);
    expect((await renew(third)).statusCode).toBe(401);
    expect((await renew(other.refreshToken)).statusCode).toBe(200);
  } finally {
    now.mockRestore();
  }
  const rows = await sql`SELECT 1 FROM login_sessions WHERE user_id = ${session.user.id}`;
  expect(rows).toHaveLength(0);
});

test('a made-up token that names a session does not end it', async () => {
  const session = await newSession();
  const [id, secret, signature] = session.refreshToken.split('.');
  const now = vi.spyOn(app.get(Clock), 'now').mockReturnValue(new Date(Date.now() + 60_000));
  try {
    const made = [
      `${id}.${'x'.repeat(43)}`,
      `${id}.${'x'.repeat(43)}.${signature}`,
      `${id}.${secret}`,
    ];
    for (const refreshToken of made) {
      expect((await send('refresh', { refreshToken })).statusCode).toBe(401);
    }
    const { refreshToken } = session;
    expect((await send('refresh', { refreshToken })).statusCode).toBe(200);
  } finally {
    now.mockRestore();
  }
});

test('a refresh token given before sessions were named in it still works', async () => {
  const session = await newSession();
  const old = 'o'.repeat(20) + uuidv7();
  const hash = createHash('sha256').update(old).digest('hex');
  await sql`UPDATE login_sessions SET token_hash = ${hash} WHERE user_id = ${session.user.id}`;
  const renewed = await send('refresh', { refreshToken: old });
  expect(renewed.statusCode).toBe(200);
  const next = renewed.json().refreshToken;
  expect((await send('refresh', { refreshToken: next })).statusCode).toBe(200);
});

test('a blocked user cannot refresh and the session is removed', async () => {
  const session = await newSession();
  await sql`UPDATE users SET status = 'blocked' WHERE id = ${session.user.id}`;
  const res = await send('refresh', { refreshToken: session.refreshToken });
  expect(res.json().code).toBe('auth.account_blocked');
  const rows = await sql`SELECT 1 FROM login_sessions WHERE user_id = ${session.user.id}`;
  expect(rows).toHaveLength(0);
});

test('logout needs a signed-in user and ends that session only', async () => {
  const session = await newSession();
  const anonymous = await send('logout', { refreshToken: session.refreshToken });
  expect(anonymous.statusCode).toBe(401);

  const res = await send('logout', { refreshToken: session.refreshToken }, session.accessToken);
  expect(res.statusCode).toBe(204);
  expect((await send('refresh', { refreshToken: session.refreshToken })).statusCode).toBe(401);
  const twice = await send('logout', { refreshToken: session.refreshToken }, session.accessToken);
  expect(twice.statusCode).toBe(204);
});

test("someone else's refresh token cannot be ended", async () => {
  const mine = await newSession();
  const theirs = await newSession();
  await send('logout', { refreshToken: theirs.refreshToken }, mine.accessToken);
  expect((await send('refresh', { refreshToken: theirs.refreshToken })).statusCode).toBe(200);
});

test('revokeAll ends every session of a user', async () => {
  const session = await newSession();
  const second = (
    await send('login', {
      email: await userEmail(session.user.id),
      password: 'correct horse battery',
    })
  ).json();
  await app.get(RefreshTokenService).revokeAll(session.user.id);
  expect((await send('refresh', { refreshToken: session.refreshToken })).statusCode).toBe(401);
  expect((await send('refresh', { refreshToken: second.refreshToken })).statusCode).toBe(401);
});

async function userEmail(id: string): Promise<string> {
  const [row] = await sql`SELECT email FROM users WHERE id = ${id}`;
  return String(row?.email);
}

test('refresh with a malformed body is a validation problem', async () => {
  const res = await send('refresh', {});
  expect(res.statusCode).toBe(422);
});

test('sessions that ran out are removed at night, the others stay', async () => {
  const [old, live] = [await newSession(), await newSession()];
  await sql`UPDATE login_sessions SET expires_at = now() - interval '1 day'
    WHERE user_id = ${old.user.id}`;
  await app.get(JobService).run(removeExpiredSessions, {});
  const left = await sql`SELECT user_id FROM login_sessions
    WHERE user_id IN (${old.user.id}, ${live.user.id})`;
  expect(left.map((row) => row.user_id)).toEqual([live.user.id]);
});
