import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { removeUnusedFile } from '../src/files/file.service.js';
import { ObjectStorage } from '../src/files/object-storage.js';
import { fileReferences } from '../src/files/unused-file.js';
import { JobService } from '../src/jobs/jobs.service.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
beforeAll(async () => {
  t = await startTestApp();
});
afterAll(() => t.stop());

const professional = async () => {
  const pro = await t.fixtures.hairdresser();
  return { ...pro, as: { userId: pro.id, role: 'hairdresser' } as const };
};
type As = Awaited<ReturnType<typeof professional>>['as'];

const start = (as: As, mimeType = 'image/webp', sizeBytes = 5) =>
  t.call('POST', 'files/uploads', as, { mimeType, sizeBytes });
const send = async (url: string, body: string, type = 'image/webp') =>
  (await fetch(url, { method: 'PUT', body, headers: { 'content-type': type } })).status;
async function uploaded(as: As, mimeType = 'image/webp'): Promise<string> {
  const { fileId, uploadUrl } = (await start(as, mimeType)).json();
  expect(await send(uploadUrl, 'hello', mimeType)).toBe(200);
  return fileId;
}
const clean = (fileId: string) => t.app.get(JobService).run(removeUnusedFile, { fileId });
const keyOf = async (fileId: string): Promise<string | undefined> =>
  (await t.sql`SELECT storage_key FROM files WHERE id = ${fileId}`)[0]?.storage_key;

test('the link takes exactly the announced file, and nothing else', async () => {
  const pro = await professional();
  const res = await start(pro.as);
  expect(res.statusCode).toBe(201);
  const { fileId, uploadUrl, headers } = res.json();
  expect(headers).toEqual({ 'content-type': 'image/webp' });
  expect(await send(uploadUrl, 'hello world')).toBe(403);
  expect(await send(uploadUrl, 'hello', 'text/html')).toBe(403);
  expect(await send(uploadUrl.replace(fileId, uuidv7()), 'hello')).toBe(403);
  expect(await send(uploadUrl, 'hello')).toBe(200);
  expect(await keyOf(fileId)).toBe(`uploads/${pro.id}/${fileId}.webp`);
});

test('bad types, too large files and visitors are refused', async () => {
  const { as } = await professional();
  expect((await start(as, 'image/svg+xml')).statusCode).toBe(422);
  expect((await start(as, 'image/webp', 0)).statusCode).toBe(422);
  const large = await start(as, 'image/webp', 10_000_001);
  expect([large.statusCode, large.json().code]).toEqual([413, 'file.too_large']);
  expect((await start(as, 'video/mp4', 10_000_001)).statusCode).toBe(201);
  const body = { mimeType: 'image/webp', sizeBytes: 5 };
  expect((await t.call('POST', 'files/uploads', undefined, body)).statusCode).toBe(401);
});

test('a photo joins the gallery once it arrived, and is erased when deleted', async () => {
  const pro = await professional();
  const add = (fileId: string, as: As = pro.as) => t.call('POST', 'me/gallery', as, { fileId });
  const pending = (await start(pro.as)).json().fileId;
  expect((await add(pending)).json().code).toBe('file.not_uploaded');

  const fileId = await uploaded(pro.as);
  expect((await add(fileId, (await professional()).as)).statusCode).toBe(404);
  const added = await add(fileId);
  expect(added.statusCode).toBe(201);
  expect(added.json()).toMatchObject({ id: fileId, type: 'image' });
  expect((await add(fileId)).statusCode).toBe(201);
  expect((await t.get(`hairdressers/${pro.id}/gallery`)).json()).toMatchObject({ total: 1 });

  await clean(fileId);
  const key = (await keyOf(fileId)) ?? '';
  const storage = t.app.get(ObjectStorage);
  expect(await storage.has(key)).toBe(true);
  const url = `hairdressers/${pro.id}/gallery/${fileId}`;
  expect((await t.call('DELETE', url, pro.as)).statusCode).toBe(204);
  await clean(fileId);
  await clean(fileId);
  expect([await keyOf(fileId), await storage.has(key)]).toEqual([undefined, false]);

  const client = { userId: await t.fixtures.user('client'), role: 'client' } as const;
  expect((await t.call('POST', 'me/gallery', client, { fileId })).statusCode).toBe(403);
  expect((await t.call('POST', 'me/gallery', pro.as, { fileId: 'x' })).statusCode).toBe(422);
});

test('the plan limits the photos, even when added at once', async () => {
  const pro = await professional();
  const plan = uuidv7();
  await t.sql`INSERT INTO plans (id, code, price, currency) VALUES (${plan}, ${plan}, 900, 'EUR')`;
  await t.sql`INSERT INTO plan_limits (plan_id, resource, max_amount) VALUES (${plan}, 'photos', 1)`;
  await t.sql`INSERT INTO billing_customers (user_id, stripe_customer_id) VALUES (${pro.id}, ${pro.id})`;
  await t.sql`INSERT INTO subscriptions (id, user_id, plan_id, stripe_subscription_id, status,
      current_period_start, current_period_end)
    VALUES (${uuidv7()}, ${pro.id}, ${plan}, ${pro.id}, 'active', '2020-01-01', '2040-01-01')`;
  const ids = await Promise.all([uploaded(pro.as), uploaded(pro.as)]);
  const sent = await Promise.all(
    ids.map((fileId) => t.call('POST', 'me/gallery', pro.as, { fileId })),
  );
  expect(sent.map((res) => res.statusCode).toSorted()).toEqual([201, 403]);
});

test('pictures of their own hairstyle are replaced as a list', async () => {
  const pro = await professional();
  const terms = { price: { amount: 100, currency: 'EUR' }, durationMinutes: 30 };
  const created = await t.call('POST', 'me/services', pro.as, {
    ...terms,
    hairstyle: { name: 'Pictured' },
  });
  const url = `me/services/${created.json().id}/images`;
  const set = (fileIds: string[], as: As = pro.as) => t.call('PUT', url, as, { fileIds });
  const [first, second] = [await uploaded(pro.as), await uploaded(pro.as)];
  const ids = async (fileIds: string[]) =>
    (await set(fileIds)).json().images.map((image: { id: string }) => image.id);
  expect(await ids([first])).toEqual([first]);
  expect(await ids([first, second])).toEqual([first, second]);
  expect(await ids([second])).toEqual([second]);
  await Promise.all([clean(first), clean(second)]);
  expect([await keyOf(first), typeof (await keyOf(second))]).toEqual([undefined, 'string']);

  expect((await set([await uploaded(pro.as, 'video/mp4')])).json().code).toBe('file.wrong_type');
  expect((await set([], (await professional()).as)).statusCode).toBe(404);
  const braids = await t.fixtures.hairstyle('Official pictured');
  const official = await t.fixtures.service(pro.id, braids);
  const refused = await t.call('PUT', `me/services/${official}/images`, pro.as, { fileIds: [] });
  expect(refused.json().code).toBe('service.official_hairstyle');
});

test('imported pictures keep their row, and every link to a file is known', async () => {
  const { id } = await t.fixtures.file(`https://old.example.com/${uuidv7()}.jpg`);
  await clean(id);
  expect(await keyOf(id)).toContain('https://old.example.com/');
  const [found] = await t.sql`SELECT count(*)::int AS total FROM pg_constraint
    WHERE contype = 'f' AND confrelid = 'files'::regclass`;
  expect(fileReferences).toHaveLength(found?.total);
});

test('production refuses the local storage key', () => {
  expect(() => loadEnv({ ...process.env, NODE_ENV: 'production' })).toThrow(/STORAGE_ENDPOINT/);
});
