import 'reflect-metadata';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { FixedClock } from '../src/common/clock/clock.js';
import { loadEnv } from '../src/config/env.js';
import { RateLimitStore } from '../src/rate-limit/rate-limit.store.js';
import { RedisService } from '../src/redis/redis.service.js';

const clock = new FixedClock(new Date('2026-01-01T00:00:00Z'));
const services: RedisService[] = [];

function start(overrides: Partial<ReturnType<typeof loadEnv>> = {}) {
  const redis = new RedisService({ ...loadEnv(), ...overrides });
  services.push(redis);
  redis.onModuleInit();
  return redis;
}

let first: RedisService;
let second: RedisService;

beforeAll(async () => {
  first = start();
  second = start();
  await vi.waitUntil(() => first.isReady && second.isReady, { timeout: 5000 });
});
afterAll(() => {
  for (const redis of services) redis.onApplicationShutdown();
});

test('two API instances share one limit', async () => {
  const [a, b] = [new RateLimitStore(clock, first), new RateLimitStore(clock, second)];
  expect(await a.hit('shared', 2, 60)).toBe(0);
  expect(await b.hit('shared', 2, 60)).toBe(0);
  expect(await a.hit('shared', 2, 60)).toBe(60);
  clock.advance(20_000);
  expect(await b.hit('shared', 2, 60)).toBe(40);
  clock.advance(40_000);
  expect(await b.hit('shared', 2, 60)).toBe(0);
});

test('simultaneous hits are all counted', async () => {
  const stores = [new RateLimitStore(clock, first), new RateLimitStore(clock, second)];
  const waits = await Promise.all(
    Array.from({ length: 40 }, (_, i) => stores[i % 2]?.hit('burst', 10, 60)),
  );
  expect(waits.filter((wait) => wait === 0)).toHaveLength(10);
});

test('counters expire by themselves and carry the prefix', async () => {
  await new RateLimitStore(clock, first).hit('expiring', 5, 60);
  const key = first.key('rate-limit:expiring');
  expect(key).toMatch(/^test-.+:rate-limit:expiring$/);
  const left = await first.client.pTTL(key);
  expect(left).toBeGreaterThan(0);
  expect(left).toBeLessThanOrEqual(60_000);
});

test('without Redis each instance still enforces the limit', async () => {
  // Port 1 refuses connections.
  const down = start({ REDIS_URL: 'redis://127.0.0.1:1' });
  const store = new RateLimitStore(clock, down);
  expect(down.isReady).toBe(false);
  expect(await store.hit('alone', 1, 60)).toBe(0);
  expect(await store.hit('alone', 1, 60)).toBe(60);
});

test('a connection lost while running falls back instead of failing', async () => {
  const redis = start();
  await vi.waitUntil(() => redis.isReady, { timeout: 5000 });
  const store = new RateLimitStore(clock, redis);
  expect(await store.hit('lost', 1, 60)).toBe(0);
  redis.client.destroy();
  // A fresh count in memory: the first hit passes, the second is refused.
  expect(await store.hit('lost', 1, 60)).toBe(0);
  expect(await store.hit('lost', 1, 60)).toBe(60);
});

test('production needs its own Redis address', () => {
  expect(() => loadEnv({ ...process.env, NODE_ENV: 'production', REDIS_URL: undefined })).toThrow(
    'REDIS_URL',
  );
});
