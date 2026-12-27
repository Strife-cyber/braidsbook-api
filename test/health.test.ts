import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { FALLBACK_LIMITS } from '../src/rate-limit/rate-limit.policies.js';
import { RedisService } from '../src/redis/redis.service.js';

let app: NestFastifyApplication;

beforeAll(async () => {
  app = await createApp(false);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app.close();
});

test('GET /api/v2/health reports the API, the database and Redis are up', async () => {
  // Redis connects in the background.
  await vi.waitUntil(() => app.get(RedisService).isReady, { timeout: 5000 });
  const res = await app.inject({ method: 'GET', url: '/api/v2/health' });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ status: 'ok', database: 'up', redis: 'up' });
});

test('probes are never refused for asking too often', async () => {
  const statuses = new Set<number>();
  for (let i = 0; i < FALLBACK_LIMITS.default.limit + 5; i++) {
    statuses.add((await app.inject({ method: 'GET', url: '/api/v2/health' })).statusCode);
  }
  expect([...statuses]).toEqual([200]);
});
