import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
beforeAll(async () => {
  t = await startTestApp();
});
afterAll(() => t.stop());

const client = async () => ({ userId: await t.fixtures.user('client'), role: 'client' }) as const;
const douala = { label: 'Akwa, Douala', latitude: 4.05, longitude: 9.7, countryCode: 'cm' };

test('a client saves a home, reads it back and changes it', async () => {
  const me = await client();
  expect((await t.call('GET', 'me/home', me)).json()).toEqual({ place: null });

  const saved = await t.call('PUT', 'me/home', me, douala);
  expect(saved.statusCode).toBe(200);
  expect(saved.json().place).toMatchObject({
    label: 'Akwa, Douala',
    latitude: 4.05,
    longitude: 9.7,
    countryCode: 'CM',
    timezone: 'Africa/Douala',
  });
  expect((await t.call('GET', 'me/home', me)).json()).toEqual(saved.json());

  await t.call('PUT', 'me/home', me, { ...douala, label: 'Bonapriso' });
  expect((await t.call('GET', 'me/home', me)).json().place.label).toBe('Bonapriso');
  expect((await t.call('GET', 'me/home', await client())).json()).toEqual({ place: null });
});

test('two clients saving the same Google place at once share it', async () => {
  const input = { ...douala, googlePlaceId: `g-${uuidv7()}` };
  const people = [await client(), await client(), await client()];
  const saved = await Promise.all(people.map((as) => t.call('PUT', 'me/home', as, input)));
  expect(saved.map((res) => res.statusCode)).toEqual([200, 200, 200]);
  expect(new Set(saved.map((res) => res.json().place.id)).size).toBe(1);
});

test('refuses bad places, unsupported countries and other roles', async () => {
  const me = await client();
  const code = async (body: object) => (await t.call('PUT', 'me/home', me, body)).json().code;
  expect(await code({ ...douala, latitude: 91 })).toBe('common.validation_failed');
  expect(await code({ label: 'Only text' })).toBe('common.validation_failed');
  expect(await code({ ...douala, countryCode: 'ZZ' })).toBe('registration.country_unsupported');
  expect((await t.call('GET', 'me/home')).statusCode).toBe(401);
  const pro = { userId: (await t.fixtures.hairdresser()).id, role: 'hairdresser' } as const;
  expect((await t.call('PUT', 'me/home', pro, douala)).statusCode).toBe(403);
});
