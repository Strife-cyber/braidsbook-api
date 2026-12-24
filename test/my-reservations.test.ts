import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
const people = {} as Record<'ana' | 'ben' | 'pro' | 'staff' | 'owner' | 'stranger', string>;
let salonId: string;
let early: string;
let late: string;
let atSalon: string;

const as = {
  client: (userId: string) => ({ userId, role: 'client' }) as const,
  pro: (userId: string) => ({ userId, role: 'hairdresser' }) as const,
  owner: (userId: string) => ({ userId, role: 'salon_owner' }) as const,
};
type Who = Parameters<typeof t.call>[2];
const ids = async (who: Who, url = 'reservations') => {
  const res = await t.call('GET', url, who);
  expect(res.statusCode).toBe(200);
  return res.json().items.map((item: { id: string }) => item.id);
};

beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Listed braids');
  people.ana = await t.fixtures.user('client', 'Ana');
  people.ben = await t.fixtures.user('client', 'Ben');
  const pro = await t.fixtures.hairdresser({ firstName: 'Pro' });
  const staff = await t.fixtures.hairdresser({ firstName: 'Staff' });
  const salon = await t.fixtures.salon({ name: 'Listed salon' });
  await t.fixtures.member(salon.id, staff.id);
  Object.assign(people, { pro: pro.id, staff: staff.id, owner: salon.ownerId });
  people.stranger = (await t.fixtures.salon()).ownerId;
  salonId = salon.id;
  const booking = { hairstyleId: braids, placeId: pro.placeId };
  early = await t.fixtures.booking({
    ...booking,
    clientId: people.ana,
    hairdresserId: pro.id,
    startsAt: '2030-03-01T10:00:00Z',
    rating: 5,
  });
  late = await t.fixtures.booking({
    ...booking,
    clientId: people.ana,
    hairdresserId: pro.id,
    startsAt: '2030-03-05T10:00:00Z',
    status: 'pending',
  });
  atSalon = await t.fixtures.booking({
    ...booking,
    clientId: people.ben,
    hairdresserId: staff.id,
    salonId,
    startsAt: '2030-03-03T10:00:00Z',
    status: 'cancelled',
  });
  await t.sql`INSERT INTO reservation_cancellations VALUES (${atSalon}, NULL, 'No answer', '2030-03-03')`;
});
afterAll(() => t.stop());

test('everyone sees the bookings they take part in, latest appointment first', async () => {
  expect(await ids(as.client(people.ana))).toEqual([late, early]);
  expect(await ids(as.client(people.ben))).toEqual([atSalon]);
  expect(await ids(as.pro(people.pro))).toEqual([late, early]);
  expect(await ids(as.pro(people.staff))).toEqual([atSalon]);
  expect(await ids(as.owner(people.owner))).toEqual([atSalon]);
  expect(await ids(as.owner(people.stranger))).toEqual([]);
});

test('filters by status and period, sorts and pages', async () => {
  const ana = as.client(people.ana);
  expect(await ids(ana, 'reservations?order=asc')).toEqual([early, late]);
  expect(await ids(ana, 'reservations?status=pending')).toEqual([late]);
  expect(await ids(ana, 'reservations?status=pending,completed')).toEqual([late, early]);
  // The end is not included.
  const until = 'reservations?from=2030-03-01T10:00:00Z&to=2030-03-05T10:00:00Z';
  expect(await ids(ana, until)).toEqual([early]);
  const page = (await t.call('GET', 'reservations?limit=1', ana)).json();
  expect(page).toMatchObject({ total: 2, hasNext: true });
});

test('one booking, with its review and cancellation', async () => {
  const seen = await t.call('GET', `reservations/${early}`, as.pro(people.pro));
  expect(seen.json()).toMatchObject({
    id: early,
    isReviewed: true,
    cancellation: null,
    client: { firstName: 'Ana', phone: '+33600000000' },
  });
  expect(
    (await t.call('GET', `reservations/${atSalon}`, as.owner(people.owner))).json(),
  ).toMatchObject({
    salon: { id: salonId, name: 'Listed salon' },
    cancellation: { by: 'system', reason: 'No answer' },
  });
});

test('the hairdresser’s phone comes with the yes, and a salon gives its own', async () => {
  const seen = async (id: string, who: Who) =>
    (await t.call('GET', `reservations/${id}`, who)).json().hairdresser.phone;
  const own = '+33600000000';
  expect(await seen(late, as.client(people.ana))).toBeNull();
  expect(await seen(early, as.client(people.ana))).toBe(own);
  expect(await seen(atSalon, as.client(people.ben))).toBeNull();
  const booking = { hairstyleId: braids, clientId: people.ben, hairdresserId: people.staff };
  const [place] = await t.sql`SELECT place_id FROM salons WHERE id = ${salonId}`;
  const id = await t.fixtures.booking({
    ...booking,
    salonId,
    placeId: place?.place_id,
    startsAt: '2029-03-03T10:00:00Z',
  });
  expect(await seen(id, as.client(people.ben))).toBe('+33100000000');
  await t.sql`UPDATE salons SET phone = '' WHERE id = ${salonId}`;
  expect(await seen(id, as.client(people.ben))).toBeNull();
  await t.sql`UPDATE salons SET phone = '+33100000000' WHERE id = ${salonId}`;
  await t.sql`DELETE FROM reservations WHERE id = ${id}`;
});

test('someone else’s booking looks like one that does not exist', async () => {
  const status = async (id: string, who: Who) =>
    (await t.call('GET', `reservations/${id}`, who)).statusCode;
  expect(await status(early, as.client(people.ben))).toBe(404);
  expect(await status(early, as.pro(people.staff))).toBe(404);
  expect(await status(atSalon, as.owner(people.stranger))).toBe(404);
  expect(await status(uuidv7(), as.client(people.ana))).toBe(404);
  expect(await status(early, { userId: uuidv7(), role: 'admin' })).toBe(403);
  expect(await status(early, undefined)).toBe(401);
});

test('a salon’s bookings are for its owner, filtered by hairdresser', async () => {
  const url = `salons/${salonId}/reservations`;
  expect(await ids(as.owner(people.owner), url)).toEqual([atSalon]);
  expect(await ids(as.owner(people.owner), `${url}?hairdresserId=${people.pro}`)).toEqual([]);
  expect((await t.call('GET', url, as.owner(people.stranger))).statusCode).toBe(404);
  expect((await t.call('GET', url, as.pro(people.staff))).statusCode).toBe(403);
  const bad = `${url}?status=nope`;
  expect((await t.call('GET', bad, as.owner(people.owner))).statusCode).toBe(422);
});
