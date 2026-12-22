import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { AccessTokenService } from '../src/auth/access-token.service.js';
import { CurrentUser, type CurrentUserData, Public, Roles } from '../src/auth/auth.decorators.js';
import { AuthModule } from '../src/auth/auth.module.js';
import { PasswordService } from '../src/auth/password.service.js';
import { RefreshTokenService } from '../src/auth/refresh-token.service.js';
import { Clock, FixedClock } from '../src/common/clock/clock.js';
import { CommonModule } from '../src/common/common.module.js';
import { ProblemFilter } from '../src/common/errors/problem.filter.js';
import { loadEnv } from '../src/config/env.js';
import { DbModule } from '../src/db/db.module.js';
import * as schema from '../src/db/schema/index.js';

@Controller('t')
class TestController {
  @Public()
  @Get('open')
  open() {
    return { ok: true };
  }

  @Get('me')
  me(@CurrentUser() user: CurrentUserData) {
    return user;
  }

  @Roles('admin')
  @Get('admin')
  admin() {
    return { ok: true };
  }
}

@Module({
  imports: [CommonModule, DbModule, AuthModule],
  controllers: [TestController],
  providers: [{ provide: APP_FILTER, useClass: ProblemFilter }],
})
class TestModule {}

const clock = new FixedClock(new Date('2026-01-01T00:00:00Z'));
let app: NestFastifyApplication;
let tokens: AccessTokenService;
let refresh: RefreshTokenService;
let sql: postgres.Sql;
const userId = uuidv7();

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [TestModule] })
    .overrideProvider(Clock)
    .useValue(clock)
    .compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  tokens = app.get(AccessTokenService);
  refresh = app.get(RefreshTokenService);
  sql = postgres(loadEnv().DATABASE_URL, { max: 1, onnotice: () => {} });
  await drizzle(sql, { schema })
    .insert(schema.users)
    .values({ id: userId, email: `${userId}@example.com`, roleId: 1 });
});

afterAll(async () => {
  await sql.end();
  await app.close();
});

const get = (url: string, token?: string) =>
  app.inject({
    method: 'GET',
    url,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

test('public routes need no token', async () => {
  expect((await get('/t/open')).statusCode).toBe(200);
});

test('a protected route without a token is auth.unauthenticated', async () => {
  const res = await get('/t/me');
  expect(res.statusCode).toBe(401);
  expect(res.json().code).toBe('auth.unauthenticated');
});

test('a valid token reaches the route and exposes the current user', async () => {
  const token = await tokens.sign({ userId, role: 'client', adminLevel: null, language: 'en' });
  const res = await get('/t/me', token);
  expect(res.json()).toEqual({ userId, role: 'client', adminLevel: null, language: 'en' });
});

test('the profile language from the token drives the error language', async () => {
  const token = await tokens.sign({ userId, role: 'client', adminLevel: null, language: 'en' });
  const res = await get('/t/admin', token);
  expect(res.statusCode).toBe(403);
  expect(res.json()).toMatchObject({ code: 'auth.forbidden', title: 'Access forbidden' });
});

test('the right role passes', async () => {
  const token = await tokens.sign({ userId, role: null, adminLevel: 'admin', language: 'fr' });
  expect((await get('/t/admin', token)).statusCode).toBe(200);
});

test('tampered and expired tokens are refused', async () => {
  const token = await tokens.sign({ userId, role: 'client', adminLevel: null, language: 'fr' });
  expect(await tokens.verify(`${token}x`)).toBeUndefined();
  clock.advance(16 * 60_000);
  expect(await tokens.verify(token)).toBeUndefined();
  expect((await get('/t/me', token)).statusCode).toBe(401);
  clock.setNow(new Date('2026-01-01T00:00:00Z'));
});

test('refresh tokens rotate, and the old one stops working', async () => {
  const first = await refresh.issue(userId);
  const rotated = await refresh.rotate(first);
  expect(rotated?.userId).toBe(userId);
  expect(rotated?.token).not.toBe(first);
  expect(await refresh.rotate(first)).toBeUndefined();
  const second = rotated?.token ?? '';
  await refresh.revoke(second);
  expect(await refresh.rotate(second)).toBeUndefined();
});

test('an expired refresh token cannot rotate', async () => {
  const token = await refresh.issue(userId);
  clock.advance(31 * 86_400_000);
  expect(await refresh.rotate(token)).toBeUndefined();
  clock.setNow(new Date('2026-01-01T00:00:00Z'));
});

test('passwords hash with argon2 and verify', async () => {
  const passwords = app.get(PasswordService);
  const hash = await passwords.hash('correct horse');
  expect(hash).toMatch(/^\$argon2id\$/);
  expect(await passwords.verify(hash, 'correct horse')).toBe(true);
  expect(await passwords.verify(hash, 'wrong')).toBe(false);
});
