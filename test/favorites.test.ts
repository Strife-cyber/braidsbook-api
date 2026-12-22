import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { AccountDeletionService } from '../src/identity/account-deletion.service.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let zoe: { id: string };
let ana: { id: string };

const client = async () => ({ userId: await t.fixtures.user('client'), role: 'client' }) as const;
const saved = async (as: Awaited<ReturnType<typeof client>>, query = '') => {
  const res = await t.call('GET', `me/favorites${query}`, as);
  expect(res.statusCode).toBe(200);
  return res.json();
};
const names = (body: { items: { firstName: string }[] }) => body.items.map((i) => i.firstName);

beforeAll(async () => {
  t = await startTestApp();
  zoe = await t.fixtures.hairdresser({ firstName: 'Zoe' });
  ana = await t.fixtures.hairdresser({ firstName: 'Ana' });
});
afterAll(() => t.stop());

test('a client saves, lists and removes hairdressers; saving and removing twice is fine', async () => {
  const me = await client();
  for (const id of [zoe.id, ana.id, ana.id]) {
    expect((await t.call('PUT', `me/favorites/${id}`, me)).statusCode).toBe(204);
  }
  const body = await saved(me);
  expect(names(body)).toEqual(['Ana', 'Zoe']);
  expect(body).toMatchObject({ total: 2, hasNext: false });
  expect(body.items[0]).toMatchObject({ id: ana.id, distanceKm: null, rating: { count: 0 } });
  expect(await saved(me, '?limit=1')).toMatchObject({ total: 2, hasNext: true });

  for (let i = 0; i < 2; i++) {
    expect((await t.call('DELETE', `me/favorites/${ana.id}`, me)).statusCode).toBe(204);
  }
  expect(names(await saved(me))).toEqual(['Zoe']);
});

test('each client has their own list', async () => {
  const [me, other] = [await client(), await client()];
  await t.call('PUT', `me/favorites/${zoe.id}`, me);
  await t.call('DELETE', `me/favorites/${zoe.id}`, other);
  expect((await saved(other)).total).toBe(0);
  expect((await saved(me)).total).toBe(1);
});

test('only clients have favourites, and only real hairdressers can be saved', async () => {
  const me = await client();
  const url = `me/favorites/${zoe.id}`;
  expect((await t.call('GET', 'me/favorites')).statusCode).toBe(401);
  expect((await t.call('PUT', url)).statusCode).toBe(401);
  const hairdresser = { userId: ana.id, role: 'hairdresser' } as const;
  expect((await t.call('PUT', url, hairdresser)).json().code).toBe('auth.forbidden');
  expect((await t.call('PUT', `me/favorites/${uuidv7()}`, me)).statusCode).toBe(404);
  expect((await t.call('PUT', `me/favorites/${me.userId}`, me)).statusCode).toBe(404);
  expect((await t.call('PUT', 'me/favorites/nope', me)).statusCode).toBe(422);
  expect((await t.call('GET', 'me/favorites?limit=201', me)).statusCode).toBe(422);
});

test('a blocked hairdresser is hidden from the list until unblocked', async () => {
  const me = await client();
  const { id } = await t.fixtures.hairdresser();
  await t.call('PUT', `me/favorites/${id}`, me);
  await t.sql`UPDATE users SET status = 'blocked' WHERE id = ${id}`;
  expect((await saved(me)).total).toBe(0);
  await t.sql`UPDATE users SET status = 'active' WHERE id = ${id}`;
  expect((await saved(me)).total).toBe(1);
});

test('deleting an account removes its favourites, on both sides', async () => {
  const [me, other] = [await client(), await client()];
  const gone = await t.fixtures.hairdresser();
  await t.call('PUT', `me/favorites/${zoe.id}`, me);
  await t.call('PUT', `me/favorites/${gone.id}`, other);
  const deletion = t.app.get(AccountDeletionService);
  await deletion.delete(me.userId, { confirmDeletion: true });
  await deletion.delete(gone.id, { confirmDeletion: true });
  const rows = await t.sql`SELECT 1 FROM hairdresser_favorites
    WHERE user_id IN (${me.userId}, ${other.userId})`;
  expect(rows).toHaveLength(0);
});
