import 'reflect-metadata';
import postgres from 'postgres';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { DB, type Db } from '../src/db/db.module.js';
import { administrators } from '../src/db/schema/index.js';
import { AccountDeletionService } from '../src/identity/account-deletion.service.js';
import { startTestApp } from './support/fixtures.js';

// A Monday morning in the fixture calendar.
const MONDAY_9 = '2030-01-07T08:00:00.000Z';
let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
type As = NonNullable<Parameters<typeof t.call>[2]>;

beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Deleted braids');
  await t.sql`INSERT INTO product_categories (id, name) VALUES (9417, 'Soins Deleted')`;
});
afterAll(() => t.stop());

const remove = (as: As) => t.call('DELETE', 'users/me', as, { confirmDeletion: true });
const client = async (): Promise<As> => ({
  userId: await t.fixtures.user('client'),
  role: 'client',
});
const professional = async () => {
  const pro = await t.fixtures.hairdresser();
  await t.fixtures.service(pro.id, braids);
  return pro;
};
const book = (as: As, hairdresserId: string) =>
  t.call('POST', 'reservations', as, {
    hairstyleId: braids,
    hairdresserId,
    mode: 'pro_place',
    startsAt: MONDAY_9,
  });

test('a booking being saved while an account is deleted still blocks the deletion', async () => {
  const other = postgres(process.env.DATABASE_URL as string, { max: 1, onnotice: () => {} });
  try {
    for (const side of ['client', 'hairdresser'] as const) {
      const [me, pro] = [await client(), await professional()];
      const leaving: As = side === 'client' ? me : { userId: pro.id, role: 'hairdresser' };
      let deletion: ReturnType<typeof remove> | undefined;
      await other.begin(async (tx) => {
        await tx`INSERT INTO reservations (id, client_id, hairdresser_id, hairstyle_id, starts_at,
            duration_minutes, price, mode, place_id, status)
          VALUES (${uuidv7()}, ${me.userId}, ${pro.id}, ${braids}, ${MONDAY_9}, 60, 4500,
            'pro_place', ${pro.placeId}, 'pending')`;
        deletion = remove(leaving);
        // Long enough for the deletion to look at the bookings it can see.
        await Promise.race([deletion, new Promise((done) => setTimeout(done, 500))]);
      });
      const res = await deletion;
      expect(res?.statusCode, side).toBe(409);
      const [user] = await t.sql`SELECT status FROM users WHERE id = ${leaving.userId}`;
      expect(user?.status).toBe('active');
    }
  } finally {
    await other.end();
  }
});

test('a deleted account books and orders nothing with a token it still has', async () => {
  const [me, pro, seller] = [await client(), await professional(), await client()];
  const created = await t.call('POST', 'products', seller, {
    name: 'Gel',
    price: { amount: 900, currency: 'EUR' },
    categoryId: 9417,
    stockQuantity: 5,
  });
  expect(created.statusCode, created.body).toBe(201);
  expect((await remove(me)).statusCode).toBe(204);
  const booked = await book(me, pro.id);
  expect(booked.json().code).toBe('auth.unauthenticated');
  const ordered = await t.call('POST', 'products/orders', me, {
    items: [{ productId: created.json().id, quantity: 1 }],
    fulfillment: 'pickup',
  });
  expect(ordered.json().code).toBe('auth.unauthenticated');
  expect(await t.sql`SELECT 1 FROM reservations WHERE client_id = ${me.userId}`).toHaveLength(0);
  expect(await t.sql`SELECT 1 FROM orders WHERE buyer_id = ${me.userId}`).toHaveLength(0);
  expect((await remove(me)).statusCode).toBe(401);
});

test('deleting an account and booking at the same time never leaves a booking behind', async () => {
  for (let round = 0; round < 5; round++) {
    const [me, pro] = [await client(), await professional()];
    const [booked, ...deleted] = await Promise.all([
      book(me, pro.id),
      remove(me),
      remove({ userId: pro.id, role: 'hairdresser' }),
    ]);
    const statuses = [booked, ...deleted].map((res) => res.statusCode);
    expect(statuses.filter((status) => status >= 500)).toEqual([]);
    if (booked.statusCode === 201) expect(statuses).toEqual([201, 409, 409]);
  }
});

test('an appointment that has started blocks the deletion until it ends', async () => {
  const [me, pro] = [await client(), await t.fixtures.hairdresser()];
  const start = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
  // It lasts an hour.
  const id = await t.fixtures.booking({
    clientId: me.userId,
    hairdresserId: pro.id,
    hairstyleId: braids,
    placeId: pro.placeId,
    status: 'accepted',
    startsAt: start(30),
  });
  const check = async () => (await t.call('GET', 'users/me/deletion-check', me)).json();
  expect(await check()).toMatchObject({ upcomingReservations: 1, canDelete: false });
  expect((await remove(me)).json().code).toBe('account.deletion_blocked');
  await t.sql`UPDATE reservations SET starts_at = ${start(61)} WHERE id = ${id}`;
  expect(await check()).toMatchObject({ upcomingReservations: 0, canDelete: true });
  // A new time that is still to come counts too.
  await t.sql`UPDATE reservations SET status = 'rescheduling' WHERE id = ${id}`;
  await t.sql`INSERT INTO reschedule_proposals VALUES (${id}, ${MONDAY_9}, 'Late')`;
  expect(await check()).toMatchObject({ upcomingReservations: 1, canDelete: false });
});

test('the check says that the last super administrator cannot leave', async () => {
  const me: As = { userId: await t.fixtures.user('super_admin'), role: 'super_admin' };
  await t.fixtures.user('super_admin');
  const res = await t.call('GET', 'users/me/deletion-check', me);
  expect(res.json()).toMatchObject({ lastSuperAdmin: false, canDelete: true });
  const rollback = new Error('rollback');
  const alone = t.app.get<Db>(DB).transaction(async (tx) => {
    await tx.delete(administrators);
    await tx.insert(administrators).values({ userId: me.userId, level: 'super_admin' });
    const found = await t.app.get(AccountDeletionService).check(me.userId, tx);
    expect(found).toMatchObject({ lastSuperAdmin: true, canDelete: false });
    throw rollback;
  });
  await expect(alone).rejects.toBe(rollback);
});
