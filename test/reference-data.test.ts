import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import postgres from 'postgres';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from '../src/app.js';
import { FileUrls } from '../src/common/files/file-urls.js';
import { loadEnv } from '../src/config/env.js';

let app: NestFastifyApplication;
let sql: postgres.Sql;

// The database is shared by all test files, so every search is scoped to this prefix.
const prefix = `ref-${uuidv7()}`;
const braids = uuidv7();

const get = (url: string, headers: Record<string, string> = {}) =>
  app.inject({ method: 'GET', url: `/api/v2/${url}`, headers, remoteAddress: '10.9.0.1' });
const names = (body: { items: { name: string }[] }) =>
  body.items.map((item) => item.name.replace(`${prefix} `, ''));

beforeAll(async () => {
  app = await createApp(false);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  sql = postgres(process.env.DATABASE_URL as string, { max: 1, onnotice: () => {} });

  const adminId = uuidv7();
  await sql`INSERT INTO users (id, email) VALUES (${adminId}, ${`${adminId}@example.com`})`;
  await sql`INSERT INTO administrators (user_id, level) VALUES (${adminId}, 'admin')`;
  const add = (id: string, name: string, type: string, official = true) =>
    sql`INSERT INTO hairstyles (id, created_by, is_official, name, description, type)
      VALUES (${id}, ${adminId}, ${official}, ${`${prefix} ${name}`}, 'Nice', ${type})`;
  await add(uuidv7(), 'Twists', 'braided');
  await add(braids, 'Box braids', 'braided');
  await add(uuidv7(), 'Afro 100%', 'unbraided');
  await add(uuidv7(), 'Private style', 'braided', false);

  const oldUrl = `https://old.example.com/${prefix}.jpg`;
  for (const key of [`hairstyles/${prefix}/a b.webp`, oldUrl]) {
    const fileId = uuidv7();
    await sql`INSERT INTO files (id, storage_key, mime_type) VALUES (${fileId}, ${key}, 'image/webp')`;
    await sql`INSERT INTO hairstyle_images (hairstyle_id, file_id) VALUES (${braids}, ${fileId})`;
  }
});

afterAll(async () => {
  await sql.end();
  await app.close();
});

test('the official catalogue is public, sorted by name and has its pictures', async () => {
  const res = await get(`hairstyles?search=${prefix}`);
  expect(res.statusCode).toBe(200);
  const body = res.json();
  expect(names(body)).toEqual(['Afro 100%', 'Box braids', 'Twists']);
  expect(body).toMatchObject({ total: 3, hasNext: false });
  expect(body.items[0].images).toEqual([]);
  expect(body.items[1]).toEqual({
    id: braids,
    name: `${prefix} Box braids`,
    description: 'Nice',
    type: 'braided',
    images: [
      `http://localhost:9000/braidsbook/hairstyles/${prefix}/a%20b.webp`,
      `https://old.example.com/${prefix}.jpg`,
    ],
  });
});

test('the catalogue is searched without case and filtered by type', async () => {
  const search = await get(`hairstyles?search=${encodeURIComponent(`${prefix} BOX`)}`);
  expect(names(search.json())).toEqual(['Box braids']);
  const type = await get(`hairstyles?search=${prefix}&type=braided`);
  expect(names(type.json())).toEqual(['Box braids', 'Twists']);
});

test('% and _ are searched as plain characters', async () => {
  const percent = await get(`hairstyles?search=${encodeURIComponent('100%')}`);
  expect(names(percent.json())).toContain('Afro 100%');
  const wildcard = await get(`hairstyles?search=${encodeURIComponent(`${prefix}%Box`)}`);
  expect(wildcard.json()).toEqual({ items: [], total: 0, hasNext: false });
});

test('the catalogue is paged', async () => {
  const first = (await get(`hairstyles?search=${prefix}&limit=2`)).json();
  expect(names(first)).toEqual(['Afro 100%', 'Box braids']);
  expect(first).toMatchObject({ total: 3, hasNext: true });
  const second = (await get(`hairstyles?search=${prefix}&limit=2&offset=2`)).json();
  expect(names(second)).toEqual(['Twists']);
  expect(second.hasNext).toBe(false);
});

test('an unknown type or a page over the cap is a validation problem', async () => {
  for (const query of ['type=nope', 'limit=201', 'offset=-1']) {
    const res = await get(`hairstyles?${query}`);
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe('common.validation_failed');
  }
});

test('the countries are public and carry dial code and currency', async () => {
  const res = await get('countries');
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual(
    expect.arrayContaining([
      { code: 'CA', dialCode: '+1', currency: 'CAD' },
      { code: 'CM', dialCode: '+237', currency: 'XAF' },
      { code: 'FR', dialCode: '+33', currency: 'EUR' },
      { code: 'US', dialCode: '+1', currency: 'USD' },
    ]),
  );
});

test('a trailing slash in the public file address does not double up', () => {
  const urls = new FileUrls({ ...loadEnv(), FILES_PUBLIC_URL: 'https://cdn.example.com/' });
  expect(urls.publicUrl('a/b.webp')).toBe('https://cdn.example.com/a/b.webp');
});

test('production does not start with the local file address', () => {
  const production = { ...process.env, NODE_ENV: 'production' };
  expect(() => loadEnv(production)).toThrow('FILES_PUBLIC_URL');
  expect(() => loadEnv({ ...production, FILES_PUBLIC_URL: 'https://cdn.example.com' })).not.toThrow(
    'FILES_PUBLIC_URL',
  );
});
