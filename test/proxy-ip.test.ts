import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from '../src/app.js';

let app: NestFastifyApplication;
beforeAll(async () => {
  process.env.TRUST_PROXY_HOPS = '1';
  app = await createApp(false);
  app
    .getHttpAdapter()
    .getInstance()
    .get('/ip', (request, reply) => reply.send(request.ip));
  await app.init();
});
afterAll(async () => {
  delete process.env.TRUST_PROXY_HOPS;
  await app.close();
});

const ipFor = async (headers: Record<string, string>) =>
  (await app.getHttpAdapter().getInstance().inject({ url: '/ip', headers })).body;

test('behind one proxy, the address it saw is the client', async () => {
  expect(await ipFor({ 'x-forwarded-for': '203.0.113.9' })).toBe('203.0.113.9');
});

test('an address the client wrote itself is not believed', async () => {
  expect(await ipFor({ 'x-forwarded-for': '6.6.6.6, 203.0.113.9' })).toBe('203.0.113.9');
});
