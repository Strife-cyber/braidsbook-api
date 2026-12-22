import 'reflect-metadata';
import { globSync, readFileSync } from 'node:fs';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { SETTINGS } from '../src/admin/setting-registry.js';
import { invitationDays } from '../src/salon-team/invitation.service.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
type As = NonNullable<Parameters<typeof t.call>[2]>;
let admin: As;
let root: As;
beforeAll(async () => {
  t = await startTestApp();
  admin = { userId: await t.fixtures.user('admin'), role: 'admin' };
  root = { userId: await t.fixtures.user('super_admin'), role: 'super_admin' };
});
afterAll(() => t.stop());

const api = (method: Parameters<typeof t.call>[0], path: string, body?: object, as = admin) =>
  t.call(method, `admin/${path}`, as, body);
const audited = async (entityId: string) =>
  (await api('GET', `audit?entityId=${entityId}`))
    .json()
    .items.map((i: { action: string }) => i.action);

async function upload(as: As): Promise<string> {
  const type = 'image/webp';
  const started = await t.call('POST', 'files/uploads', as, { mimeType: type, sizeBytes: 5 });
  const { fileId, uploadUrl } = started.json();
  await fetch(uploadUrl, { method: 'PUT', body: 'hello', headers: { 'content-type': type } });
  return fileId;
}

test('an announcement is published, changed by another administrator and removed', async () => {
  const [one, two] = [await upload(admin), await upload(root)];
  const res = await api('POST', 'announcements', { title: 'Summer', imageFileIds: [one] });
  expect(res.statusCode).toBe(201);
  const { id, ...created } = res.json();
  expect(created).toEqual({
    title: 'Summer',
    body: '',
    closingText: '',
    active: true,
    images: [{ id: one, url: expect.any(String) }],
    createdAt: expect.any(String),
  });
  const shown = async () =>
    (await t.get('announcements')).json().some((item: { id: string }) => item.id === id);
  expect(await shown()).toBe(true);
  const changes = { active: false, imageFileIds: [two, one] };
  const changed = await api('PUT', `announcements/${id}`, changes, root);
  expect(changed.json()).toMatchObject({
    title: 'Summer',
    active: false,
    images: [{ id: two }, { id: one }],
  });
  expect(await shown()).toBe(false);
  const off = (await api('GET', 'announcements?active=false')).json().items;
  expect(off).toContainEqual(changed.json());
  expect((await api('DELETE', `announcements/${id}`)).statusCode).toBe(204);
  for (const method of ['GET', 'DELETE'] as const) {
    expect((await api(method, `announcements/${id}`)).statusCode).toBe(404);
  }
  expect((await audited(id)).toSorted()).toEqual([
    'announcement.changed',
    'announcement.created',
    'announcement.deleted',
  ]);
  expect((await api('POST', 'announcements', { title: ' ' })).statusCode).toBe(422);
});

test('a super administrator changes a setting and puts the default back', async () => {
  const path = `settings/${invitationDays.key}`;
  const value = () => t.app.get(SettingsService).get(invitationDays);
  expect((await api('PUT', path, { value: 10 })).statusCode).toBe(403);
  expect((await api('PUT', path, { value: 0 }, root)).statusCode).toBe(422);
  expect((await api('PUT', path, {}, root)).statusCode).toBe(422);
  try {
    expect((await api('PUT', path, { value: 10 }, root)).json()).toEqual({
      key: invitationDays.key,
      value: 10,
      isDefault: false,
      updatedAt: expect.any(String),
    });
    expect(await value()).toBe(10);
  } finally {
    await api('DELETE', path, undefined, root);
  }
  expect(await value()).toBe(7);
  const all = (await api('GET', 'settings')).json();
  expect(all).toHaveLength(SETTINGS.length);
  expect(all).toContainEqual({
    key: invitationDays.key,
    value: 7,
    isDefault: true,
    updatedAt: null,
  });
  expect((await api('PUT', 'settings/unknown', { value: 1 }, root)).statusCode).toBe(404);
  expect((await audited(invitationDays.key)).toSorted()).toEqual([
    'setting.changed',
    'setting.reset',
  ]);
});

test('every setting of the code can be changed by an administrator', () => {
  const declared = globSync('src/**/*.ts')
    .filter((file) => !file.startsWith('src/admin/'))
    .map((file) => readFileSync(file, 'utf8'))
    .flatMap((text) =>
      /\bSetting</.test(text) ? [...text.matchAll(/^ {2}key: '([^']+)'/gm)].map((m) => m[1]) : [],
    );
  expect(declared.length).toBeGreaterThan(5);
  expect(SETTINGS.map((setting) => setting.key)).toEqual(expect.arrayContaining(declared));
  for (const { value, fallback } of SETTINGS) expect(value.safeParse(fallback).success).toBe(true);
});

test('product categories are added, renamed and removed while unused', async () => {
  const add = (name: string) => api('POST', 'product-categories', { name });
  const names = ['Perruques', 'Foulards'];
  const added = (await Promise.all(names.map(add))).map((res) => res.json());
  expect(new Set(added.map((one) => one.id)).size).toBe(2);
  const [wigs, scarves] = added;
  expect((await add('perruques')).json().code).toBe('product.category_exists');
  const rename = (id: number, name: string) => api('PUT', `product-categories/${id}`, { name });
  expect((await rename(wigs.id, 'PERRUQUES')).json()).toEqual({ id: wigs.id, name: 'PERRUQUES' });
  expect((await rename(wigs.id, 'Foulards')).json().code).toBe('product.category_exists');
  expect((await rename(32_000, 'Nothing')).statusCode).toBe(404);
  await t.sql`INSERT INTO products (id, seller_id, category_id, name, price, stock_quantity)
    VALUES (${uuidv7()}, ${await t.fixtures.user('client')}, ${wigs.id}, 'Wig', 500, 1)`;
  const remove = (id: number) => api('DELETE', `product-categories/${id}`);
  expect((await remove(wigs.id)).json().code).toBe('product.category_in_use');
  expect((await remove(scarves.id)).statusCode).toBe(204);
  expect((await remove(scarves.id)).statusCode).toBe(404);
});

test('the content routes are closed to everyone else', async () => {
  const client: As = { userId: await t.fixtures.user('client'), role: 'client' };
  for (const path of ['announcements', 'settings']) {
    expect((await api('GET', path, undefined, client)).statusCode).toBe(403);
  }
  expect((await api('POST', 'product-categories', { name: 'X' }, client)).statusCode).toBe(403);
});
