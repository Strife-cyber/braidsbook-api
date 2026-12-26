import 'reflect-metadata';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
beforeAll(async () => {
  t = await startTestApp();
});
afterAll(() => t.stop());

type Client = { userId: string; role: 'client' };
type Item = { id: string; reasons: string[]; bestOffer: { hairdresser: { id: string } } };

// The database is shared by all test files, so each test has a town of its own.
let towns = 0;
const town = () => ({ latitude: 60 + ++towns, longitude: -100 });
const client = async (): Promise<Client> => ({
  userId: await t.fixtures.user('client'),
  role: 'client',
});
const recent = (days = 20) => new Date(Date.now() - days * 86_400_000).toISOString();
const around = (at: { latitude: number; longitude: number }, more = '') =>
  `recommendations/hairstyles?latitude=${at.latitude}&longitude=${at.longitude}${more}`;

async function listed(url: string, as: Client): Promise<{ area: string; items: Item[] }> {
  const res = await t.call('GET', url, as);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}
const ids = ({ items }: { items: Item[] }) => items.map(({ id }) => id);

test('a client sees hairstyles that suit their past, with the offer and the reasons', async () => {
  const at = town();
  const me = await client();
  const [braids, wash] = [await t.fixtures.hairstyle('Rec A'), await t.fixtures.hairstyle('Rec B')];
  await t.sql`UPDATE hairstyles SET type = 'unbraided' WHERE id = ${wash}`;
  const picture = await t.fixtures.file();
  await t.sql`INSERT INTO hairstyle_images (hairstyle_id, file_id) VALUES (${braids}, ${picture.id})`;
  const ana = await t.fixtures.hairdresser({ ...at, firstName: 'Ana', country: 'CA' });
  const service = await t.fixtures.service(ana.id, braids);
  await t.fixtures.service(ana.id, wash);
  await t.fixtures.booking({
    clientId: me.userId,
    hairdresserId: ana.id,
    hairstyleId: braids,
    placeId: ana.placeId,
    startsAt: recent(),
    rating: 5,
  });

  const body = await listed(around(at), me);
  expect(body.area).toBe('point');
  expect(ids(body)).toEqual([braids, wash]);
  expect(body.items[0]).toEqual({
    id: braids,
    name: 'Rec A',
    type: 'braided',
    images: [picture.url],
    bookedBefore: true,
    reasons: ['booked_before', 'known_hairdresser', 'in_price_range', 'close'],
    basedOn: { id: braids, name: 'Rec A' },
    hairdresserCount: 1,
    bestOffer: {
      serviceId: service,
      price: { amount: 4500, currency: 'CAD' },
      durationMinutes: 90,
      distanceKm: 0,
      hairdresser: { id: ana.id, firstName: 'Ana', lastName: 'Ndiaye', avatarUrl: null },
      salon: null,
      rating: { average: 5, count: 1 },
    },
  });
  expect(body.items[1]).toMatchObject({ bookedBefore: false, basedOn: null });
  expect(ids(await listed(around(at, '&limit=1'), me))).toEqual([braids]);
});

test('what several clients with the same taste booked is recommended', async () => {
  const at = town();
  const me = await client();
  const names = ['Rec mine', 'Rec shared', 'Rec alone'];
  const [mine = '', shared = '', alone = ''] = await Promise.all(
    names.map((name) => t.fixtures.hairstyle(name)),
  );
  await t.sql`UPDATE hairstyles SET type = 'other' WHERE id IN (${mine}, ${shared}, ${alone})`;
  const { id, placeId } = await t.fixtures.hairdresser(at);
  for (const style of [shared, alone]) await t.fixtures.service(id, style);
  const book = (clientId: string, hairstyleId: string) =>
    t.fixtures.booking({
      clientId,
      hairdresserId: id,
      hairstyleId,
      placeId,
      startsAt: recent(),
    });
  await book(me.userId, mine);
  const others = [await client(), await client(), await client()];
  for (const { userId } of others) {
    await book(userId, mine);
    await book(userId, shared);
  }
  // One client is not enough to say so: it would tell what that person booked.
  await book(others[0]?.userId ?? '', alone);

  const { items } = await listed(around(at), me);
  expect(items.map((item) => item.id)).toEqual([shared, alone]);
  expect(items[0]).toMatchObject({ reasons: expect.arrayContaining(['clients_also_booked']) });
  expect(items[0]).toMatchObject({ basedOn: { id: mine, name: 'Rec mine' } });
  expect(items[1]?.reasons).not.toContain('clients_also_booked');
});

test('only what can be booked nearby is shown', async () => {
  const at = town();
  const me = await client();
  const style = async (name: string, official = true) => t.fixtures.hairstyle(name, official);
  const offer = async (hairstyleId: string, more: object = {}) => {
    const { id } = await t.fixtures.hairdresser({ ...at, ...more });
    await t.fixtures.service(id, hairstyleId);
    return id;
  };
  const good = await style('Rec good');
  await offer(good);
  await offer(await style('Rec far'), { latitude: at.latitude + 0.5 });
  await offer(await style('Rec no hours'), { hours: false });
  await offer(await style('Rec own', false));
  const blocked = await offer(await style('Rec blocked'));
  await t.sql`UPDATE users SET status = 'blocked' WHERE id = ${blocked}`;
  expect(ids(await listed(around(at), me))).toEqual([good]);
  expect(ids(await listed(around(at, '&radiusKm=100'), me))).toHaveLength(2);
});

test('staff of a salon are offered with the price and the place of the salon', async () => {
  const at = town();
  const me = await client();
  const style = await t.fixtures.hairstyle('Rec salon');
  const salon = await t.fixtures.salon({ name: 'Chez Rec', ...at });
  const staff = await t.fixtures.hairdresser();
  await t.fixtures.member(salon.id, staff.id);
  await t.fixtures.salonService(salon.id, style, [staff.id], 6000);
  const { items } = await listed(around(at), me);
  expect(items).toHaveLength(1);
  expect(items[0]?.bestOffer).toMatchObject({
    price: { amount: 6500, currency: 'EUR' },
    distanceKm: 0,
    salon: { id: salon.id, name: 'Chez Rec' },
    hairdresser: { id: staff.id },
  });
});

test('a favourite is preferred, and a hairdresser the client rated badly is hidden', async () => {
  const at = town();
  const me = await client();
  const style = await t.fixtures.hairstyle('Rec choice');
  const [saved, bad] = [await t.fixtures.hairdresser(at), await t.fixtures.hairdresser(at)];
  for (const { id } of [saved, bad]) await t.fixtures.service(id, style);
  await t.call('PUT', `me/favorites/${saved.id}`, me);
  await t.fixtures.booking({
    clientId: me.userId,
    hairdresserId: bad.id,
    hairstyleId: style,
    placeId: bad.placeId,
    rating: 1,
  });
  const { items } = await listed(around(at), me);
  expect(items[0]).toMatchObject({
    hairdresserCount: 1,
    bestOffer: { hairdresser: { id: saved.id } },
  });
  expect(items[0]?.reasons).toContain('favorite_hairdresser');
});

test('without a point it looks around the home, then in the whole country', async () => {
  const at = town();
  const me = await client();
  const style = await t.fixtures.hairstyle('Rec home');
  const { id } = await t.fixtures.hairdresser({ ...at, country: 'CM' });
  await t.fixtures.service(id, style);
  await t.sql`UPDATE user_profiles SET country_code = 'CM' WHERE user_id = ${me.userId}`;
  const inCountry = await listed('recommendations/hairstyles?limit=50', me);
  expect(inCountry.area).toBe('country');
  expect(ids(inCountry)).toContain(style);
  expect(inCountry.items.find((item) => item.id === style)?.bestOffer).toMatchObject({
    distanceKm: null,
    price: { currency: 'XAF' },
  });

  const placeId = await t.fixtures.place(at.latitude, at.longitude, 'CM');
  await t.sql`INSERT INTO client_homes (user_id, place_id) VALUES (${me.userId}, ${placeId})`;
  const atHome = await listed('recommendations/hairstyles', me);
  expect(atHome).toMatchObject({ area: 'home', items: [{ id: style }] });
});

test('a place without hairdressers gives an empty list', async () => {
  expect((await listed(around(town()), await client())).items).toEqual([]);
});

test('it is for clients only, and wrong values are refused', async () => {
  const url = 'recommendations/hairstyles';
  expect((await t.call('GET', url)).statusCode).toBe(401);
  const { id } = await t.fixtures.hairdresser();
  const refused = await t.call('GET', url, { userId: id, role: 'hairdresser' });
  expect(refused.json().code).toBe('auth.forbidden');
  const me = await client();
  for (const query of ['latitude=4', 'limit=0', 'limit=51', 'radiusKm=0']) {
    expect((await t.call('GET', `${url}?${query}`, me)).statusCode, query).toBe(422);
  }
});
