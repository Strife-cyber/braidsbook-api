import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { Clock } from '../src/common/clock/clock.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
type As = NonNullable<Parameters<typeof t.call>[2]>;
let admin: As;
let root: As;
const person = async (role: As['role'], firstName = 'Awa', lastName = 'Ba'): Promise<As> => ({
  userId: await t.fixtures.user(role, firstName, lastName),
  role,
});
beforeAll(async () => {
  t = await startTestApp();
  admin = await person('admin');
  root = await person('super_admin');
});
afterAll(() => t.stop());

const get = (path: string, as = admin) => t.call('GET', `admin/${path}`, as);
const act = (userId: string, action: string, body: object = {}, as = admin) =>
  t.call('POST', `admin/users/${userId}/${action}`, as, body);
const kindsFor = async (userId: string) =>
  (
    await t.sql`SELECT data->'notice'->>'kind' AS kind FROM pgboss.job
      WHERE name = 'account.notice' AND data->>'userId' = ${userId}
        AND data->>'channel' = 'push' ORDER BY created_on, start_after`
  ).map((row) => row.kind);
const session = (userId: string) =>
  t.sql`INSERT INTO login_sessions (id, user_id, token_hash, expires_at)
    VALUES (${uuidv7()}, ${userId}, ${uuidv7()}, '2040-01-01')`;
const sessionsOf = async (userId: string) =>
  (await t.sql`SELECT 1 FROM login_sessions WHERE user_id = ${userId}`).length;

test('the admin routes are closed to everyone else', async () => {
  const owner = await person('salon_owner');
  for (const path of ['users', `users/${owner.userId}`, 'salons', 'products', 'audit']) {
    expect((await get(path, owner)).statusCode).toBe(403);
    expect((await t.get(`admin/${path}`)).statusCode).toBe(401);
  }
  expect((await act(admin.userId, 'block', {}, owner)).statusCode).toBe(403);
});

test('people are found by name, email, phone, role and status', async () => {
  const { userId } = await person('client', 'Zenobia', 'Quist');
  const found = async (query: string) =>
    (await get(`users?${query}`)).json().items.map((item: { id: string }) => item.id);
  expect(await found('search=nobia%20qui')).toEqual([userId]);
  expect(await found(`search=${userId}@example`)).toEqual([userId]);
  expect(await found('search=zenobia&role=hairdresser')).toEqual([]);
  expect(await found('search=zenobia&status=active')).toEqual([userId]);
  // A suspension that is over no longer counts.
  await t.sql`UPDATE users SET status = 'suspended', suspended_until = '2020-01-01' WHERE id = ${userId}`;
  expect(await found('search=zenobia&status=active')).toEqual([userId]);
  expect(await found('search=zenobia&status=suspended')).toEqual([]);
  expect((await get(`users/${userId}`)).json()).toEqual({
    id: userId,
    email: `${userId}@example.com`,
    adminLevel: null,
    emailVerified: false,
    firstName: 'Zenobia',
    lastName: 'Quist',
    phone: '+33600000000',
    avatarUrl: null,
    role: 'client',
    status: 'active',
    suspendedUntil: null,
    countryCode: 'FR',
    language: 'fr',
    createdAt: expect.any(String),
    upcomingReservations: 0,
    openOrders: 0,
    liveSubscription: false,
    activeSalon: false,
  });
  expect((await get(`users/${uuidv7()}`)).statusCode).toBe(404);
});

test('a suspension and a block sign the person out, tell them and are recorded', async () => {
  const { userId } = await person('hairdresser');
  await session(userId);
  const now = vi.spyOn(t.app.get(Clock), 'now');
  now.mockReturnValue(new Date('2030-01-01T00:00:00Z'));
  try {
    const res = await act(userId, 'suspend', { days: 3, reason: 'Spam' });
    expect(res.json()).toMatchObject({
      status: 'suspended',
      suspendedUntil: '2030-01-04T00:00:00.000Z',
    });
  } finally {
    now.mockRestore();
  }
  expect(await sessionsOf(userId)).toBe(0);
  expect((await act(userId, 'reactivate')).json()).toMatchObject({
    status: 'active',
    suspendedUntil: null,
  });
  await act(userId, 'reactivate');
  expect((await act(userId, 'suspend')).json()).toMatchObject({
    status: 'suspended',
    suspendedUntil: null,
  });
  expect((await act(userId, 'block', { reason: 'Fraud' })).json().status).toBe('blocked');
  expect((await kindsFor(userId)).toSorted()).toEqual([
    'moderation_account_blocked',
    'moderation_account_over',
    'moderation_account_restored',
    'moderation_account_suspended',
    'moderation_account_suspended',
  ]);
  const audit = (await get(`audit?entityType=user&entityId=${userId}`)).json();
  expect(audit.items.map((item: { action: string }) => item.action).toSorted()).toEqual([
    'user.blocked',
    'user.reactivated',
    'user.suspended',
    'user.suspended',
  ]);
  const [blocked] = (await get(`audit?entityId=${userId}&action=user.blocked`)).json().items;
  expect(blocked).toMatchObject({
    actor: { id: admin.userId, firstName: 'Awa' },
    details: { reason: 'Fraud' },
  });
  expect((await act(userId, 'suspend', { days: 0 })).statusCode).toBe(422);
});

test('administrators are only moderated by a super administrator', async () => {
  const other = await person('admin');
  expect((await act(other.userId, 'block')).statusCode).toBe(403);
  expect((await act(admin.userId, 'block')).statusCode).toBe(403);
  expect((await act(root.userId, 'block')).statusCode).toBe(403);
  const second = await person('super_admin');
  expect((await act(second.userId, 'block', {}, root)).statusCode).toBe(403);
  expect((await act(other.userId, 'block', {}, root)).json().status).toBe('blocked');
  const gone = await person('client');
  await t.sql`UPDATE users SET status = 'deleted' WHERE id = ${gone.userId}`;
  expect((await act(gone.userId, 'reactivate')).statusCode).toBe(404);
});

test('a salon is suspended and put back', async () => {
  const salon = await t.fixtures.salon({ name: 'Zanzibar Hair' });
  const set = (status: string, reason?: string) =>
    t.call('PUT', `admin/salons/${salon.id}/status`, admin, { status, reason });
  const [row] = (await get('salons?search=zanzibar&status=active')).json().items;
  expect(row).toMatchObject({
    id: salon.id,
    status: 'active',
    owner: { id: salon.ownerId, firstName: 'Owner' },
    members: 0,
    countryCode: 'FR',
  });
  expect((await set('suspended', 'Complaints')).json().status).toBe('suspended');
  await set('suspended');
  expect((await t.get(`salons/${salon.id}`)).statusCode).toBe(404);
  expect((await set('active')).json().status).toBe('active');
  expect((await t.get(`salons/${salon.id}`)).statusCode).toBe(200);
  expect((await kindsFor(salon.ownerId)).toSorted()).toEqual([
    'moderation_salon_restored',
    'moderation_salon_suspended',
  ]);
  expect((await get(`audit?entityId=${salon.id}`)).json().total).toBe(2);
  expect((await set('gone')).statusCode).toBe(422);
  const missing = await t.call('PUT', `admin/salons/${uuidv7()}/status`, admin, {
    status: 'closed',
  });
  expect(missing.statusCode).toBe(404);
});

test('a product is blocked for its seller too, and an archived one stays archived', async () => {
  const seller = await person('client');
  const id = uuidv7();
  await t.sql`INSERT INTO products (id, seller_id, category_id, name, price, stock_quantity)
    VALUES (${id}, ${seller.userId}, 7, 'Zebra comb', 500, 1)`;
  const set = (status: string, productId = id) =>
    t.call('PUT', `admin/products/${productId}/status`, admin, { status, reason: 'Fake' });
  expect((await set('blocked')).json().status).toBe('blocked');
  const list = (await get('products?search=zebra&status=blocked')).json();
  expect(list).toMatchObject({ total: 1, items: [{ id, seller: { id: seller.userId } }] });
  expect((await t.call('POST', `products/${id}/restore`, seller)).json().code).toBe(
    'product.blocked',
  );
  expect((await set('active')).json().status).toBe('active');
  await t.call('POST', `products/${id}/archive`, seller);
  expect((await set('active')).json().status).toBe('archived');
  expect(await kindsFor(seller.userId)).toHaveLength(2);
  expect((await set('active', uuidv7())).statusCode).toBe(404);
});
