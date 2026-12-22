import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

type As = NonNullable<Parameters<Awaited<ReturnType<typeof startTestApp>>['call']>[2]>;

let t: Awaited<ReturnType<typeof startTestApp>>;
let owner: As;
let url: string;
let salonId: string;
let staff: string;
const clients = {} as Record<'loyal' | 'rare' | 'absent' | 'gone' | 'elsewhere', string>;

beforeAll(async () => {
  t = await startTestApp();
  const salon = await t.fixtures.salon();
  salonId = salon.id;
  owner = { userId: salon.ownerId, role: 'salon_owner' };
  url = `salons/${salon.id}/clients`;
  staff = (await t.fixtures.hairdresser({ firstName: 'Awa' })).id;
  const other = (await t.fixtures.hairdresser({ firstName: 'Zoe' })).id;
  const [braids, locks] = [
    await t.fixtures.hairstyle('Braids'),
    await t.fixtures.hairstyle('Locks'),
  ];
  for (const name of ['loyal', 'rare', 'absent', 'gone', 'elsewhere'] as const) {
    clients[name] = await t.fixtures.user('client', name, 'Client_x');
  }
  const add = (clientId: string, startsAt: string, more: object = {}) =>
    t.fixtures.booking({
      clientId,
      hairdresserId: staff,
      hairstyleId: braids,
      placeId: salon.placeId,
      salonId,
      startsAt,
      ...more,
    });
  await add(clients.loyal, '2026-01-10T10:00:00Z');
  await add(clients.loyal, '2026-02-10T10:00:00Z');
  await add(clients.loyal, '2026-03-10T10:00:00Z', { hairdresserId: other, hairstyleId: locks });
  await add(clients.loyal, '2026-03-20T10:00:00Z', { status: 'no_show' });
  const theirs = await add(clients.loyal, '2026-03-21T10:00:00Z', { status: 'cancelled' });
  const ours = await add(clients.loyal, '2026-03-22T10:00:00Z', { status: 'cancelled' });
  await t.sql`INSERT INTO reservation_cancellations VALUES
    (${theirs}, ${clients.loyal}, '', '2026-03-01'), (${ours}, ${owner.userId}, '', '2026-03-01')`;
  // Outside the salon: none of its business.
  await add(clients.loyal, '2026-06-01T10:00:00Z', { salonId: undefined });
  await add(clients.elsewhere, '2026-06-01T10:00:00Z', { salonId: undefined });
  await add(clients.rare, '2026-05-01T10:00:00Z');
  await add(clients.absent, '2040-05-01T10:00:00Z', { status: 'pending' });
  await add(clients.gone, '2026-05-02T10:00:00Z');
  await t.sql`UPDATE users SET status = 'deleted' WHERE id = ${clients.gone}`;
});
afterAll(() => t.stop());

const ids = async (query = '') => {
  const page = (await t.call('GET', `${url}${query}`, owner)).json();
  return page.items.map((client: { id: string }) => client.id);
};

test('everyone who booked in the salon, with what they did there', async () => {
  const res = await t.call('GET', url, owner);
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({ total: 3, hasNext: false });
  expect(res.json().items[1]).toEqual({
    id: clients.loyal,
    firstName: 'loyal',
    lastName: 'Client_x',
    avatarUrl: null,
    phone: '+33600000000',
    visits: 3,
    totalSpent: { amount: 13500, currency: 'EUR' },
    firstVisitAt: '2026-01-10T10:00:00.000Z',
    lastVisitAt: '2026-03-10T10:00:00.000Z',
    cancellations: 1,
    noShows: 1,
  });
  expect(res.json().items[2]).toMatchObject({ id: clients.absent, visits: 0, lastVisitAt: null });
});

test('sorted, searched and paged', async () => {
  const { loyal, rare, absent } = clients;
  expect(await ids()).toEqual([rare, loyal, absent]);
  expect(await ids('?sort=visits')).toEqual([loyal, rare, absent]);
  expect(await ids('?sort=totalSpent&limit=1&offset=1')).toEqual([rare]);
  expect(await ids('?search=RARE%20client')).toEqual([rare]);
  expect(await ids('?search=t_x')).toHaveLength(3);
  expect(await ids('?search=t%25x')).toEqual([]);
});

test('one client, with what they prefer and their bookings', async () => {
  const { loyal, absent } = clients;
  expect((await t.call('GET', `${url}/${loyal}`, owner)).json()).toMatchObject({
    id: loyal,
    visits: 3,
    favoriteHairdresser: { id: staff, firstName: 'Awa' },
    favoriteHairstyle: { name: 'Braids' },
  });
  expect((await t.call('GET', `${url}/${absent}`, owner)).json()).toMatchObject({
    favoriteHairdresser: null,
    favoriteHairstyle: null,
  });
  const history = `salons/${salonId}/reservations?clientId=${loyal}`;
  expect((await t.call('GET', history, owner)).json().total).toBe(6);
  expect((await t.call('GET', `${history}&status=completed`, owner)).json().total).toBe(3);
});

test('only the owner of the salon, and only its clients', async () => {
  const status = async (path: string, as?: As) => (await t.call('GET', path, as)).statusCode;
  const stranger: As = { userId: (await t.fixtures.salon()).ownerId, role: 'salon_owner' };
  const one = `${url}/${clients.loyal}`;
  for (const path of [url, one]) {
    expect(await status(path)).toBe(401);
    expect(await status(path, { userId: staff, role: 'hairdresser' })).toBe(403);
    expect(await status(path, stranger)).toBe(404);
  }
  expect(await status(`${url}/${clients.elsewhere}`, owner)).toBe(404);
  expect(await status(`${url}/${clients.gone}`, owner)).toBe(404);
  expect(await status(`${url}/${uuidv7()}`, owner)).toBe(404);
  expect(await status(`${url}?sort=name`, owner)).toBe(422);
});
