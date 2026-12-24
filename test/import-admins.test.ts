import { expect, test } from 'vitest';
import { type Ctx, IdMap, Report } from '../import/lib.js';
import { importAdmins, importIdentity } from '../import/modules/01-identity.js';
import type { FileFactory } from '../import/shared.js';

const appUser = (id: number, email: string, extra: object = {}) => ({
  id,
  firstname: 'Awa',
  lastname: 'Ndiaye',
  created_date: new Date('2024-01-01T00:00:00Z'),
  email,
  phone: '+237600000001',
  pp_link: null,
  password: '$2b$10$appPasswordHashOfTheAccount',
  address: null,
  user_type: 'client',
  status: 'active',
  email_verified: 1,
  country: 'CM',
  suspended_until: null,
  langue: 'fr',
  timezone: null,
  lat: null,
  lng: null,
  ...extra,
});
const admin = (id: number, email: string) => ({
  id,
  firstname: 'Root',
  lastname: 'Admin',
  created_date: new Date('2024-01-01T00:00:00Z'),
  admin_type: 'root',
  password: '$2b$10$adminPasswordHash',
  email,
  status: 'active',
});

// The old database as two tables: Utilisateur (with its joins) and Admin.
async function run(users: object[], admins: object[]) {
  const ctx: Ctx = {
    files: { idFor: () => null } as unknown as FileFactory,
    my: {
      query: async (sql: string) => [sql.includes('FROM Admin') ? admins : users],
    } as unknown as Ctx['my'],
    ids: new IdMap(),
    report: new Report(),
    batch: new Map(),
  };
  await importIdentity(ctx);
  await importAdmins(ctx);
  const rows = (table: string) => ctx.batch.get(table) ?? [];
  const user = (email: string) => rows('users').find((row) => row.email === email);
  const grant = (email: string) =>
    rows('administrators').find((row) => row.user_id === user(email)?.id);
  return { user, grant, ids: ctx.ids };
}

test('an admin with a verified app account keeps that account and its password', async () => {
  const r = await run([appUser(1, 'root@braidsbook.com')], [admin(1, 'root@braidsbook.com')]);
  expect(r.grant('root@braidsbook.com')).toMatchObject({ level: 'super_admin' });
  expect(r.user('root@braidsbook.com')?.password_hash).toBe('$2b$10$appPasswordHashOfTheAccount');
});

test('an unverified app account with an admin email gets the grant but no password', async () => {
  const unverified = appUser(1, 'root@braidsbook.com', { email_verified: 0 });
  const r = await run([unverified], [admin(1, 'root@braidsbook.com')]);
  expect(r.grant('root@braidsbook.com')).toMatchObject({ level: 'super_admin' });
  expect(r.user('root@braidsbook.com')?.password_hash).toBeNull();
});

test('a blocked or suspended app account with an admin email gets no grant', async () => {
  const blocked = appUser(1, 'a@braidsbook.com', { status: 'blocked' });
  const suspended = appUser(2, 'b@braidsbook.com', { status: 'suspended' });
  const r = await run(
    [blocked, suspended],
    [admin(1, 'a@braidsbook.com'), admin(2, 'b@braidsbook.com')],
  );
  expect(r.grant('a@braidsbook.com')).toBeUndefined();
  expect(r.grant('b@braidsbook.com')).toBeUndefined();
  // Still known as the old admins, for the hairstyles they wrote.
  expect(r.ids.find('admin', 1)).toBe(r.user('a@braidsbook.com')?.id);
  expect(r.ids.find('admin', 2)).toBe(r.user('b@braidsbook.com')?.id);
});
