import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from '../src/app.js';

let app: NestFastifyApplication;

beforeAll(async () => {
  app = await createApp(false);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app.close();
});

test('GET /api/v2/health reports the API and the database are up', async () => {
  const res = await app.inject({ method: 'GET', url: '/api/v2/health' });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ status: 'ok', database: 'up' });
});
