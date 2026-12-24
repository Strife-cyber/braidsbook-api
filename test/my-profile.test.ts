import 'reflect-metadata';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
beforeAll(async () => {
  t = await startTestApp();
});
afterAll(() => t.stop());

type As = NonNullable<Parameters<typeof t.call>[2]>;
const client = async (): Promise<As> => ({
  userId: await t.fixtures.user('client'),
  role: 'client',
});
const hairdresser = async (): Promise<As> => ({
  userId: (await t.fixtures.hairdresser({ latitude: 48.85, longitude: 2.35 })).id,
  role: 'hairdresser',
});
const read = (as?: As) => t.call('GET', 'me/profile', as);
const change = (as: As, body: object) => t.call('PUT', 'me/profile', as, body);

async function uploaded(as: As, mimeType = 'image/webp'): Promise<string> {
  const res = await t.call('POST', 'files/uploads', as, { mimeType, sizeBytes: 5 });
  const { fileId, uploadUrl } = res.json();
  const headers = { 'content-type': mimeType };
  expect((await fetch(uploadUrl, { method: 'PUT', body: 'hello', headers })).status).toBe(200);
  return fileId;
}
const lyon = { label: '2 rue Neuve, Lyon', latitude: 45.76, longitude: 4.84, countryCode: 'FR' };

test('people read their profile and change only what they send', async () => {
  const as = await client();
  expect((await read(as)).json()).toEqual({
    id: as.userId,
    adminLevel: null,
    email: `${as.userId}@example.com`,
    firstName: 'Awa',
    lastName: 'Ndiaye',
    phone: '+33600000000',
    countryCode: 'FR',
    language: 'fr',
    role: 'client',
    emailVerified: false,
    avatarUrl: null,
    hairdresser: null,
  });
  const changed = await change(as, { firstName: ' Aïcha ', language: 'en' });
  expect(changed.statusCode).toBe(200);
  expect(changed.json()).toMatchObject({
    firstName: 'Aïcha',
    lastName: 'Ndiaye',
    phone: '+33600000000',
    language: 'en',
  });
});

test('a client may go by one name, a professional may not', async () => {
  const as = await client();
  const changed = await change(as, { firstName: 'Awa', lastName: '' });
  expect(changed.json()).toMatchObject({ firstName: 'Awa', lastName: '' });
  const refused = await change(await hairdresser(), { firstName: 'Awa', lastName: ' ' });
  expect(refused.json().code).toBe('common.validation_failed');
});

test('a hairdresser changes how and where they work', async () => {
  const as = await hairdresser();
  const work = {
    serviceMode: 'both',
    travelFee: { amount: 1200, currency: 'EUR' },
    bio: 'Tresses',
  };
  const changed = await change(as, {
    phone: '+33611111111',
    hairdresser: { ...work, place: lyon },
  });
  expect(changed.json()).toMatchObject({
    phone: '+33611111111',
    hairdresser: { ...work, place: { label: lyon.label, timezone: 'Europe/Paris' } },
  });
  const again = (await change(as, { hairdresser: { bio: '' } })).json();
  expect(again.hairdresser).toMatchObject({ ...work, bio: '', place: { label: lyon.label } });
});

test('prices keep their currency, and nothing is half saved', async () => {
  const as = await hairdresser();
  const douala = { label: 'Douala', latitude: 4.05, longitude: 9.7, countryCode: 'CM' };
  const code = async (body: object) => (await change(as, body)).json().code;
  const moved = { firstName: 'Changed', hairdresser: { place: douala } };
  expect(await code(moved)).toBe('profile.currency_change');
  const fee = { travelFee: { amount: 1000, currency: 'XAF' } };
  expect(await code({ hairdresser: fee })).toBe('registration.currency_mismatch');
  expect((await read(as)).json().firstName).toBe('Awa');
});

test('the picture is set, replaced and removed', async () => {
  const as = await client();
  const [first, second] = [await uploaded(as), await uploaded(as)];
  expect((await change(as, { avatarFileId: first })).json().avatarUrl).toContain(first);
  expect((await change(as, { avatarFileId: first })).statusCode).toBe(200);
  expect((await change(as, { avatarFileId: second })).json().avatarUrl).toContain(second);
  expect((await change(as, { lastName: 'Fall' })).json().avatarUrl).toContain(second);
  expect((await change(as, { avatarFileId: null })).json().avatarUrl).toBeNull();
  const released = await t.sql`SELECT data->>'fileId' AS id FROM pgboss.job
    WHERE name = 'file.remove_unused' AND start_after <= now() + interval '1 minute'
      AND data->>'fileId' IN (${first}, ${second})`;
  expect(released.map((row) => row.id).toSorted()).toEqual([first, second].toSorted());
  const theirs = await uploaded(await client());
  expect((await change(as, { avatarFileId: theirs })).statusCode).toBe(404);
  const video = await uploaded(as, 'video/mp4');
  expect((await change(as, { avatarFileId: video })).json().code).toBe('file.wrong_type');
});

test('wrong values and wrong roles are refused', async () => {
  const as = await client();
  expect((await read()).statusCode).toBe(401);
  for (const bad of [
    {},
    { firstName: '' },
    { phone: '0612' },
    { language: 'de' },
    { hairdresser: {} },
    { hairdresser: { travelFee: { amount: -1, currency: 'EUR' } } },
  ]) {
    expect((await change(as, bad)).statusCode).toBe(422);
  }
  expect((await change(as, { hairdresser: { bio: 'Hi' } })).statusCode).toBe(403);
  const admin: As = { userId: await t.fixtures.user('admin'), role: 'admin' };
  expect((await read(admin)).json()).toMatchObject({
    role: null,
    adminLevel: 'admin',
    hairdresser: null,
  });
});
