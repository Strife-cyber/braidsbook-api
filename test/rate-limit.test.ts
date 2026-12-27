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
import { Public } from '../src/auth/auth.decorators.js';
import { AuthModule } from '../src/auth/auth.module.js';
import { Clock, FixedClock } from '../src/common/clock/clock.js';
import { CommonModule } from '../src/common/common.module.js';
import { ProblemFilter } from '../src/common/errors/problem.filter.js';
import { loadEnv } from '../src/config/env.js';
import { DbModule } from '../src/db/db.module.js';
import * as schema from '../src/db/schema/index.js';
import { LimitSettingsService } from '../src/rate-limit/limit-settings.service.js';
import { MAX_WINDOWS, MemoryWindows } from '../src/rate-limit/memory-windows.js';
import { RateLimit } from '../src/rate-limit/rate-limit.decorator.js';
import { RateLimitModule } from '../src/rate-limit/rate-limit.module.js';
import { FALLBACK_LIMITS } from '../src/rate-limit/rate-limit.policies.js';
import { RedisModule } from '../src/redis/redis.module.js';

@Controller('t')
class TestController {
  @Public()
  @RateLimit('login')
  @Get('login')
  login() {
    return { ok: true };
  }

  @Get('me')
  me() {
    return { ok: true };
  }
}

@Module({
  imports: [CommonModule, DbModule, RedisModule, AuthModule, RateLimitModule],
  controllers: [TestController],
  providers: [{ provide: APP_FILTER, useClass: ProblemFilter }],
})
class TestModule {}

const clock = new FixedClock(new Date('2026-01-01T00:00:00Z'));
let app: NestFastifyApplication;
let sql: postgres.Sql;

const limits = {
  login: { limit: 2, windowSeconds: 60 },
  default: { limit: 3, windowSeconds: 60 },
} as Record<string, { limit: number; windowSeconds: number }>;

beforeAll(async () => {
  sql = postgres(loadEnv().DATABASE_URL, { max: 1, onnotice: () => {} });
  const moduleRef = await Test.createTestingModule({ imports: [TestModule] })
    .overrideProvider(Clock)
    .useValue(clock)
    .overrideProvider(LimitSettingsService)
    .useValue({ get: async (policy: string) => limits[policy] })
    .compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await sql.end();
  await app.close();
});

test('limits are read from the settings table, with a fallback when there is no row', async () => {
  const service = new LimitSettingsService(drizzle(sql, { schema }), clock);
  // Only this test uses the verification_code policy, so parallel test files are not affected.
  expect(await service.get('verification_code')).toEqual(FALLBACK_LIMITS.verification_code);
  const db = drizzle(sql, { schema });
  await db
    .insert(schema.settings)
    .values({ key: 'rate_limit.verification_code', value: { limit: 7, windowSeconds: 30 } });
  try {
    clock.advance(31_000);
    expect(await service.get('verification_code')).toEqual({ limit: 7, windowSeconds: 30 });
  } finally {
    await sql`DELETE FROM settings WHERE key = 'rate_limit.verification_code'`;
    clock.setNow(new Date('2026-01-01T00:00:00Z'));
  }
});

test('a route over its limit is refused with retry-after', async () => {
  const get = () => app.inject({ method: 'GET', url: '/t/login' });
  expect((await get()).statusCode).toBe(200);
  expect((await get()).statusCode).toBe(200);
  const third = await get();
  expect(third.statusCode).toBe(429);
  expect(third.json().code).toBe('common.too_many_requests');
  expect(third.headers['retry-after']).toBe('60');
});

test('the window resets with time', async () => {
  clock.advance(61_000);
  const res = await app.inject({ method: 'GET', url: '/t/login' });
  expect(res.statusCode).toBe(200);
});

test('a signed-in user is counted on their own, apart from the policy of other routes', async () => {
  const token = await app
    .get(AccessTokenService)
    .sign({ userId: uuidv7(), role: 'client', adminLevel: null, language: 'fr' });
  const get = () =>
    app.inject({ method: 'GET', url: '/t/me', headers: { authorization: `Bearer ${token}` } });
  expect((await get()).statusCode).toBe(200);
  expect((await get()).statusCode).toBe(200);
  expect((await get()).statusCode).toBe(200);
  expect((await get()).statusCode).toBe(429);
});

test('a flood of addresses while Redis is down does not fill the memory', () => {
  const windows = new MemoryWindows();
  const [minute, start] = [60_000, 1_000_000];
  for (let i = 0; i < MAX_WINDOWS * 3; i++) windows.hit(`ip:${i}`, minute, start + i / 100);
  expect(windows.size).toBe(MAX_WINDOWS);
  // The latest ones are still counted.
  expect(windows.hit(`ip:${MAX_WINDOWS * 3 - 1}`, minute, start + 2000).count).toBe(2);
});

test('finished counters make room before running ones do', () => {
  const windows = new MemoryWindows();
  windows.hit('long', 3_600_000, 0);
  for (let i = 0; i < MAX_WINDOWS; i++) windows.hit(`short:${i}`, 1000, 1);
  // Full: the oldest had to go, but only because nothing had finished.
  expect(windows.hit('long', 3_600_000, 2).count).toBe(1);
  windows.hit('new', 1000, 20_000);
  expect(windows.size).toBe(2);
  expect(windows.hit('long', 3_600_000, 20_001).count).toBe(2);
});
