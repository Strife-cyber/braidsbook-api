import 'reflect-metadata';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { startTestApp } from './support/fixtures.js';

const SITE = 'https://www.braidsbook.test';
const OTHER = 'https://elsewhere.test';

let t: Awaited<ReturnType<typeof startTestApp>>;
let address: string;
beforeAll(async () => {
  process.env.WEB_ORIGINS = `${SITE}, http://localhost:4200`;
  t = await startTestApp();
  await t.app.listen(0, '127.0.0.1');
  address = `http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}`;
});
afterAll(() => t.stop());

const allowed = (res: Response) => res.headers.get('access-control-allow-origin');

test('a page of the website may call the API, another one may not', async () => {
  const read = (origin: string) =>
    fetch(`${address}/api/v2/subscriptions/plans`, { headers: { origin } });
  const res = await read(SITE);
  expect(res.status).toBe(200);
  expect(allowed(res)).toBe(SITE);
  expect(res.headers.get('access-control-allow-credentials')).toBeNull();
  expect(allowed(await read('http://localhost:4200'))).toBe('http://localhost:4200');
  expect(allowed(await read(OTHER))).toBeNull();
});

test('the browser may ask first, also for a route that needs a token', async () => {
  const ask = (origin: string) =>
    fetch(`${address}/api/v2/me/profile`, {
      method: 'OPTIONS',
      headers: {
        origin,
        'access-control-request-method': 'PUT',
        'access-control-request-headers': 'authorization,content-type',
      },
    });
  const res = await ask(SITE);
  expect(res.status).toBe(204);
  expect(allowed(res)).toBe(SITE);
  expect(res.headers.get('access-control-allow-methods')).toContain('PUT');
  expect(res.headers.get('access-control-allow-headers')).toContain('authorization');
  expect(allowed(await ask(OTHER))).toBeNull();
});

test('the page can read a refusal', async () => {
  const res = await fetch(`${address}/api/v2/me/profile`, { headers: { origin: SITE } });
  expect(res.status).toBe(401);
  expect(allowed(res)).toBe(SITE);
});

test('the chat follows the same list', async () => {
  const connect = (origin: string) =>
    fetch(`${address}/api/v2/socket.io/?EIO=4&transport=polling`, { headers: { origin } });
  expect(allowed(await connect(SITE))).toBe(SITE);
  expect(allowed(await connect(OTHER))).toBeNull();
});

test('only plain addresses are accepted, and none by default', () => {
  const read = (WEB_ORIGINS?: string) => loadEnv({ ...process.env, WEB_ORIGINS }).WEB_ORIGINS;
  expect(read(undefined)).toEqual([]);
  expect(read('')).toEqual([]);
  expect(read(`${SITE},${OTHER}`)).toEqual([SITE, OTHER]);
  for (const bad of ['*', `${SITE}/`, `${SITE}/page`, 'www.braidsbook.test']) {
    expect(() => read(bad)).toThrow('WEB_ORIGINS');
  }
});
