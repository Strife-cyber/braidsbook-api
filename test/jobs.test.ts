import 'reflect-metadata';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { loadEnv } from '../src/config/env.js';
import * as schema from '../src/db/schema/index.js';
import { defineJob } from '../src/jobs/job.js';
import { JobService } from '../src/jobs/jobs.service.js';

const job = defineJob(`test-${uuidv7()}`, z.object({ n: z.number() }));
const seen: string[] = [];
const services: JobService[] = [];
let sql: postgres.Sql;

function start(name: string, worker = true) {
  const service = new JobService({ ...loadEnv(), JOBS_WORKER: worker });
  service.handle(job, async ({ n }) => {
    seen.push(`${name}:${n}`);
  });
  service.repeat(job, '0 9 1 1 *');
  services.push(service);
  return service;
}

beforeAll(() => {
  sql = postgres(process.env.DATABASE_URL as string, { max: 2, onnotice: () => {} });
});
afterAll(async () => {
  await Promise.all(services.map((service) => service.onApplicationShutdown()));
  await sql.end();
});

test('a job commits with its transaction and runs on one of two instances', async () => {
  const db = drizzle(sql, { schema });
  const sender = start('sender', false);
  const past = new Date('2026-01-01T00:00:00Z');
  const failed = db.transaction(async (tx) => {
    await sender.schedule(tx, job, { n: 1 }, past);
    throw new Error('booking refused');
  });
  await expect(failed).rejects.toThrow('booking refused');
  await db.transaction(async (tx) => {
    await sender.schedule(tx, job, { n: 2 }, past);
    await sender.schedule(tx, job, { n: 3 }, new Date('2040-01-01T00:00:00Z'));
  });

  // Saved before any worker existed, as after a restart.
  await Promise.all([start('a'), start('b')].map((service) => service.onApplicationBootstrap()));
  await vi.waitUntil(async () => {
    const [row] = await sql`SELECT count(*)::int AS done FROM pgboss.job
      WHERE name = ${job.name} AND state = 'completed'`;
    return row?.done === 1;
  }, 15_000);
  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatch(/^[ab]:2$/);
  const waiting =
    await sql`SELECT data FROM pgboss.job WHERE name = ${job.name} AND state = 'created'`;
  expect(waiting.map((row) => row.data)).toEqual([{ n: 3 }]);
  // Two instances, one schedule.
  const repeated = await sql`SELECT cron FROM pgboss.schedule WHERE name = ${job.name}`;
  expect(repeated.map((row) => row.cron)).toEqual(['0 9 1 1 *']);
});
