import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
type As = NonNullable<Parameters<typeof t.call>[2]>;
let admin: As;
let other: As;
let client: As;
beforeAll(async () => {
  t = await startTestApp();
  admin = { userId: await t.fixtures.user('admin', 'Ada', 'Min'), role: 'admin' };
  other = { userId: await t.fixtures.user('super_admin'), role: 'super_admin' };
  client = { userId: await t.fixtures.user('client'), role: 'client' };
});
afterAll(() => t.stop());

const api = (method: Parameters<typeof t.call>[0], path: string, body?: object, as = admin) =>
  t.call(method, `admin/${path}`, as, body);
const released = async (fileId: string) => {
  const [row] = await t.sql`SELECT count(*)::int AS total FROM pgboss.job
    WHERE name = 'file.remove_unused' AND start_after <= now() + interval '1 minute'
      AND data->>'fileId' = ${fileId}`;
  return row?.total === 1;
};
async function upload(as: As): Promise<string> {
  const type = 'image/webp';
  const started = await t.call('POST', 'files/uploads', as, { mimeType: type, sizeBytes: 5 });
  const { fileId, uploadUrl } = started.json();
  await fetch(uploadUrl, { method: 'PUT', body: 'hello', headers: { 'content-type': type } });
  return fileId;
}

// In the middle of an ocean, where no other test file puts a hairdresser.
const point = { latitude: -47.5, longitude: -125.25 };
const city = (more: object = {}) => ({
  slug: `city-${uuidv7()}`,
  name: 'Ocean City',
  region: 'QC',
  countryCode: 'ca',
  ...point,
  radiusKm: 10,
  intros: { fr: 'Bonjour', en: 'Hello' },
  published: true,
  ...more,
});

async function hairdressersThere(total: number) {
  const braids = await t.fixtures.hairstyle('Ocean braids');
  for (let i = 0; i < total; i++) {
    const pro = await t.fixtures.hairdresser({ ...point, country: 'CA' });
    await t.fixtures.service(pro.id, braids);
  }
}

test('a city page appears once it has enough hairdressers', async () => {
  const image = await upload(admin);
  const body = city({ imageFileId: image });
  const res = await api('POST', 'cities', body);
  expect(res.statusCode).toBe(201);
  const { id } = res.json();
  expect(res.json()).toEqual({
    ...body,
    id,
    countryCode: 'CA',
    imageUrl: expect.any(String),
    hairdressers: 0,
  });
  const listed = async (query = '') =>
    (await t.get(`cities${query}`)).json().find((one: { slug: string }) => one.slug === body.slug);
  await hairdressersThere(4);
  expect(await listed()).toBeUndefined();
  expect((await t.get(`cities/${body.slug}`)).statusCode).toBe(404);
  await hairdressersThere(1);
  const found = await listed('?countryCode=ca');
  expect(found).toMatchObject({ name: 'Ocean City', ...point, radiusKm: 10, hairdressers: 5 });
  expect(found).not.toHaveProperty('id');
  expect(await listed('?countryCode=FR')).toBeUndefined();
  expect((await t.get(`cities/${body.slug}`)).json()).toEqual({ ...found, intros: body.intros });
  const near = `latitude=${point.latitude}&longitude=${point.longitude}&radiusKm=10`;
  expect((await t.get(`hairdressers?${near}`)).json().total).toBe(5);

  // Not published any more: only administrators see it.
  const draft = { ...body, imageFileId: null, intros: { fr: 'Salut', en: null }, published: false };
  const changed = await api('PUT', `cities/${id}`, draft, other);
  expect(changed.json()).toMatchObject({ intros: draft.intros, imageUrl: null, hairdressers: 5 });
  expect(await released(image)).toBe(true);
  expect((await t.get(`cities/${body.slug}`)).statusCode).toBe(404);
  expect((await api('GET', 'cities')).json()).toContainEqual(changed.json());
  expect((await api('DELETE', `cities/${id}`)).statusCode).toBe(204);
  expect((await api('DELETE', `cities/${id}`)).statusCode).toBe(404);
  expect((await api('PUT', `cities/${id}`, draft)).statusCode).toBe(404);
});

test('a city needs its texts, a known country and an address of its own', async () => {
  const body = city({ published: false });
  expect((await api('POST', 'cities', body)).statusCode).toBe(201);
  expect((await api('POST', 'cities', body)).json().code).toBe('website.slug_taken');
  const status = async (more: object) => (await api('POST', 'cities', city(more))).statusCode;
  expect(await status({ intros: { fr: 'Bonjour', en: null } })).toBe(422);
  expect(await status({ countryCode: 'ZZ' })).toBe(422);
  expect(await status({ slug: 'Not Good' })).toBe(422);
  expect(await status({ radiusKm: 0 })).toBe(422);
  expect(await status({ imageFileId: uuidv7() })).toBe(404);
});

test('an article is a draft until it is published', async () => {
  const cover = await upload(admin);
  const body = {
    slug: `article-${uuidv7()}`,
    language: 'en',
    title: `Care ${uuidv7()}`,
    summary: 'In short',
    body: 'At length',
    coverFileId: cover,
  };
  const res = await api('POST', 'articles', body);
  expect(res.statusCode).toBe(201);
  const { id } = res.json();
  expect(res.json()).toEqual({
    ...body,
    id,
    coverUrl: expect.any(String),
    author: { firstName: 'Ada', lastName: 'Min' },
    publishedAt: null,
  });
  expect((await api('POST', 'articles', body)).json().code).toBe('website.slug_taken');
  expect((await t.get(`articles/${body.slug}`)).statusCode).toBe(404);
  const slugs = async (query = '') =>
    (await t.get(`articles?limit=200${query}`)).json().items.map((a: { slug: string }) => a.slug);
  expect(await slugs()).not.toContain(body.slug);

  // Another administrator publishes it: the author stays.
  const published = await api('PUT', `articles/${id}`, { ...body, published: true }, other);
  const { publishedAt } = published.json();
  expect(publishedAt).toEqual(expect.any(String));
  const read = (await t.get(`articles/${body.slug}`)).json();
  expect(read).toMatchObject({ body: 'At length', author: { firstName: 'Ada' }, publishedAt });
  expect(await slugs('&language=en')).toContain(body.slug);
  expect(await slugs('&language=fr')).not.toContain(body.slug);
  const [item] = (await t.get('articles?limit=1&language=en')).json().items;
  expect(item).not.toHaveProperty('body');

  const again = { ...body, title: 'Better', coverFileId: null, published: true };
  expect((await api('PUT', `articles/${id}`, again)).json()).toMatchObject({
    title: 'Better',
    coverUrl: null,
    publishedAt,
  });
  expect(await released(cover)).toBe(true);
  const found = await api('GET', 'articles?search=Better&published=true&language=en');
  expect(found.json()).toMatchObject({ total: 1, items: [{ id }] });
  expect((await api('GET', 'articles?search=Better&published=false')).json().total).toBe(0);
  expect((await api('DELETE', `articles/${id}`)).statusCode).toBe(204);
  for (const method of ['GET', 'DELETE'] as const) {
    expect((await api(method, `articles/${id}`)).statusCode).toBe(404);
  }
  expect((await api('GET', `audit?entityId=${id}`)).json().total).toBe(4);
});

test('only administrators write, and only complete articles', async () => {
  for (const path of ['cities', 'articles', `articles/${uuidv7()}`]) {
    expect((await api('GET', path, undefined, client)).statusCode).toBe(403);
    expect((await t.get(`admin/${path}`)).statusCode).toBe(401);
  }
  expect((await api('POST', 'cities', city(), client)).statusCode).toBe(403);
  expect((await api('POST', 'articles', {}, client)).statusCode).toBe(403);
  expect((await api('POST', 'articles', { slug: 'x', language: 'de' })).statusCode).toBe(422);
  expect((await t.get('articles?language=de')).statusCode).toBe(422);
  expect((await t.get('cities/nowhere')).statusCode).toBe(404);
});
