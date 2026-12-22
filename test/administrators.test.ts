import 'reflect-metadata';
import { drizzle } from 'drizzle-orm/postgres-js';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { makeSuperAdmin } from '../src/admin/first-super-admin.js';
import * as schema from '../src/db/schema/index.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
type As = NonNullable<Parameters<typeof t.call>[2]>;
let root: As;

beforeAll(async () => {
  t = await startTestApp();
  root = { userId: await t.fixtures.user('super_admin'), role: 'super_admin' };
});
afterAll(() => t.stop());

const base = 'admin/administrators';
const staff = (email: string, level = 'admin') => ({
  email,
  firstName: 'Sam',
  lastName: 'Staff',
  countryCode: 'CA',
  level,
});
const levelOf = async (userId: string) =>
  (await t.sql`SELECT level FROM administrators WHERE user_id = ${userId}`)[0]?.level;

test('only a super administrator manages administrators', async () => {
  const admin: As = { userId: await t.fixtures.user('admin'), role: 'admin' };
  const target = await t.fixtures.user('client');
  expect((await t.call('GET', base, admin)).statusCode).toBe(403);
  expect((await t.call('POST', base, admin, staff('a@b.co'))).statusCode).toBe(403);
  expect((await t.call('PUT', `${base}/${target}`, admin, { level: 'admin' })).statusCode).toBe(
    403,
  );
  expect((await t.call('DELETE', `${base}/${root.userId}`, admin)).statusCode).toBe(403);
  expect((await t.get(base)).statusCode).toBe(401);
});

test('a staff account is created without app role or password', async () => {
  const email = `${uuidv7()}@example.com`;
  const res = await t.call('POST', base, root, staff(email));
  expect(res.statusCode).toBe(201);
  const { id } = res.json();
  expect(res.json()).toMatchObject({ email, role: null, level: 'admin' });
  const [user] = await t.sql`SELECT role_id, password_hash FROM users WHERE id = ${id}`;
  expect(user).toEqual({ role_id: null, password_hash: null });
  const [code] = await t.sql`SELECT purpose FROM verification_codes WHERE user_id = ${id}`;
  expect(code?.purpose).toBe('password_reset');
  expect((await t.call('POST', base, root, staff(email))).json().code).toBe('auth.email_taken');
  expect((await t.call('POST', base, root, { email })).statusCode).toBe(422);
  const list = (await t.call('GET', `${base}?limit=200`, root)).json();
  expect(list.items.map((item: { id: string }) => item.id)).toContain(id);
});

test('an app account is granted access, changed and revoked, and keeps its app role', async () => {
  const userId = await t.fixtures.user('hairdresser');
  const put = (level: string) => t.call('PUT', `${base}/${userId}`, root, { level });
  expect((await put('admin')).json()).toMatchObject({ role: 'hairdresser', level: 'admin' });
  expect((await put('super_admin')).json()).toMatchObject({ level: 'super_admin' });
  expect((await put('owner')).statusCode).toBe(422);
  expect((await t.call('DELETE', `${base}/${userId}`, root)).statusCode).toBe(204);
  expect(await levelOf(userId)).toBeUndefined();
  expect((await t.call('DELETE', `${base}/${userId}`, root)).statusCode).toBe(404);
  const missing = await t.call('PUT', `${base}/${uuidv7()}`, root, { level: 'admin' });
  expect(missing.statusCode).toBe(404);
  const actions = await t.sql`SELECT action FROM audit_log WHERE entity_id = ${userId} ORDER BY id`;
  expect(actions.map((row) => row.action)).toEqual([
    'admin.granted',
    'admin.level_changed',
    'admin.revoked',
  ]);
});

test('nobody changes their own access, and a revoked super administrator can do nothing', async () => {
  expect((await t.call('DELETE', `${base}/${root.userId}`, root)).statusCode).toBe(403);
  const gone: As = { userId: await t.fixtures.user('client'), role: 'super_admin' };
  const res = await t.call('PUT', `${base}/${root.userId}`, gone, { level: 'admin' });
  expect(res.statusCode).toBe(403);
  expect(await levelOf(root.userId)).toBe('super_admin');
});

test('the command line makes the first super administrator, new or existing', async () => {
  const db = drizzle(t.sql, { schema });
  const email = `${uuidv7()}@example.com`;
  const account = { email, firstName: 'Ro', lastName: 'Ot', countryCode: 'CA' } as const;
  const now = new Date('2030-01-01T00:00:00Z');
  const first = await makeSuperAdmin(db, { ...account, language: 'fr' }, now);
  const again = await makeSuperAdmin(db, { ...account, language: 'fr' }, now);
  expect(first.created).toBe(true);
  expect(again).toEqual({ userId: first.userId, created: false });
  expect(await levelOf(first.userId)).toBe('super_admin');
});
