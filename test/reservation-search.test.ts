import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { closeSearch, openSearch, widenSearch } from '../src/booking/search/search-plan.js';
import { JobService } from '../src/jobs/jobs.service.js';
import { daytime } from './support/daytime.js';
import { startTestApp } from './support/fixtures.js';

// The fixture calendar: Monday 9-12 and 13-18, Tuesday 9-12, in Paris (UTC+1 in January).
const MONDAY_9 = '2030-01-07T08:00:00.000Z';
let t: Awaited<ReturnType<typeof startTestApp>>;
let jobs: JobService;
let now: () => number;

beforeAll(async () => {
  t = await startTestApp();
  jobs = t.app.get(JobService);
  now = daytime(t.app);
});
afterAll(() => t.stop());

const as = (userId: string) => ({ userId, role: 'hairdresser' }) as const;
type Who = Parameters<typeof t.call>[2];

// Its own hairstyle, so only the hairdressers of the scene can be found. One degree of latitude
// is about 111 km.
async function scene(input: { mode?: string; status?: string } = {}) {
  const braids = await t.fixtures.hairstyle('Searched braids');
  const client = {
    userId: await t.fixtures.user('client', 'Ana', 'Secret'),
    role: 'client',
  } as const;
  const neighbour = async (km: number, price = 4500, mode: 'both' | 'pro_place' = 'both') => {
    const pro = await t.fixtures.hairdresser({ latitude: 10 + km / 111, longitude: 10, mode });
    await t.fixtures.service(pro.id, braids, price);
    return pro;
  };
  const first = await neighbour(0);
  await t.call('PUT', 'me/home', client, {
    label: '1 Secret Street',
    latitude: 10,
    longitude: 10,
    countryCode: 'FR',
  });
  const book = async (extra: object = {}) => {
    const body = { hairstyleId: braids, hairdresserId: first.id, startsAt: MONDAY_9 };
    const mode = input.mode ?? 'pro_place';
    const res = await t.call('POST', 'reservations', client, { ...body, mode, ...extra });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  };
  return { braids, client, first, neighbour, book };
}

const open = (reservationId: string) => jobs.run(openSearch, { reservationId });
const search = async (who: Who, id: string) =>
  (await t.call('GET', `reservations/${id}/search`, who)).json();
const answer = (id: string, hairdresserId: string, what: 'accept' | 'decline') =>
  t.call('POST', `me/search-offers/${id}/${what}`, as(hairdresserId));
const choose = (who: Who, id: string, hairdresserId: string) =>
  t.call('POST', `reservations/${id}/search/choose`, who, { hairdresserId });
const offers = async (id: string) =>
  Object.fromEntries(
    (
      await t.sql`SELECT hairdresser_id, status FROM search_offers WHERE reservation_id = ${id}`
    ).map((row) => [row.hairdresser_id, row.status]),
  );
const planned = async (id: string) =>
  (
    await t.sql`SELECT name, data, start_after FROM pgboss.job
      WHERE data->>'reservationId' = ${id} AND name LIKE 'search.%' ORDER BY start_after`
  ).map((row) => ({ name: row.name, radiusKm: row.data.radiusKm, at: row.start_after as Date }));
const kinds = async (userId: string) =>
  (await t.sql`SELECT kind FROM notifications WHERE user_id = ${userId} ORDER BY id`).map(
    (row) => row.kind,
  );

test('from booking to choice: the whole story', async () => {
  const s = await scene();
  const [near, far] = [await s.neighbour(2, 5000), await s.neighbour(4, 4000)];
  const outside = await s.neighbour(8);
  const id = await s.book();
  const [plan] = await planned(id);
  expect(plan?.name).toBe('search.open');
  expect(((plan?.at.getTime() ?? 0) - now()) / 3_600_000).toBeCloseTo(4, 1);
  expect((await t.call('GET', `reservations/${id}/search`, s.client)).statusCode).toBe(404);

  await open(id);
  expect(await offers(id)).toEqual({ [near.id]: 'waiting', [far.id]: 'waiting' });
  expect(await search(s.client, id)).toMatchObject({ isOpen: true, askedCount: 2, offers: [] });
  await jobs.run(widenSearch, { reservationId: id, radiusKm: 10 });
  expect(await offers(id)).toMatchObject({ [outside.id]: 'waiting' });

  expect((await answer(id, far.id, 'accept')).statusCode).toBe(204);
  expect((await answer(id, near.id, 'accept')).statusCode).toBe(204);
  const seen = await search(s.client, id);
  expect(seen.offers.map((o: { hairdresser: { id: string } }) => o.hairdresser.id)).toEqual([
    near.id,
    far.id,
  ]);
  expect(seen.offers[0]).toMatchObject({
    distanceKm: 2,
    durationMinutes: 90,
    total: { amount: 5000, currency: 'EUR' },
    place: { id: near.placeId },
  });

  const chosen = await choose(s.client, id, far.id);
  expect(chosen.statusCode).toBe(200);
  expect(chosen.json()).toMatchObject({
    status: 'accepted',
    startsAt: MONDAY_9,
    price: { amount: 4000 },
    hairdresser: { id: far.id },
    place: { id: far.placeId },
  });
  expect(chosen.json().conversationId).not.toBeNull();
  expect(await offers(id)).toEqual({
    [near.id]: 'closed',
    [far.id]: 'chosen',
    [outside.id]: 'closed',
  });
  expect(await search(s.client, id)).toMatchObject({
    isOpen: false,
    outcome: 'client_chose',
    newReservationId: chosen.json().id,
    offers: [],
  });
  const old = (await t.call('GET', `reservations/${id}`, s.client)).json();
  expect(old).toMatchObject({ status: 'cancelled', cancellation: { by: 'system' } });
  expect(await kinds(s.client.userId)).toEqual(['offer_accepted']);
  expect(await kinds(far.id)).toEqual(['offer_received', 'offer_chosen']);
  expect(await kinds(near.id)).toEqual(['offer_received', 'search_closed']);
  expect(await kinds(outside.id)).toEqual(['offer_received']);
  // Tapping twice gives the same booking.
  expect((await choose(s.client, id, far.id)).json().id).toBe(chosen.json().id);
});

test('a refusal starts the search at once and the coupon follows to the new booking', async () => {
  const s = await scene();
  const other = await s.neighbour(1, 6000);
  const code = uuidv7();
  await t.sql`INSERT INTO coupons (id, code, client_id, discount_type, discount_value, valid_from, valid_until)
    VALUES (${code}, ${code}, ${s.client.userId}, 'percentage', 10, '2020-01-01', '2040-01-01')`;
  const id = await s.book({ couponCode: code });
  await t.call('POST', `reservations/${id}/refuse`, as(s.first.id));
  const due = (await planned(id)).filter((job) => job.at.getTime() <= now() + 1000);
  expect(due.map((job) => job.name)).toEqual(['search.open']);

  await open(id);
  await answer(id, other.id, 'accept');
  const res = (await choose(s.client, id, other.id)).json();
  expect(res).toMatchObject({ discount: { amount: 600 }, total: { amount: 5400 } });
  expect((await t.call('GET', `reservations/${id}`, s.client)).json()).toMatchObject({
    status: 'refused',
    discount: { amount: 0 },
  });
});

test('the search plans its widenings and its end', async () => {
  const s = await scene();
  await s.neighbour(1);
  const id = await s.book();
  await open(id);
  await open(id);
  const later = (await planned(id)).filter((job) => job.name !== 'search.open');
  expect(later.map((job) => job.radiusKm ?? job.name)).toEqual([
    10,
    15,
    20,
    25,
    30,
    'search.close',
  ]);
  const [firstJob, last] = [later[0], later.at(-1)];
  expect(((last?.at.getTime() ?? 0) - now()) / 60_000).toBeCloseTo(40, 0);
  expect(((firstJob?.at.getTime() ?? 0) - now()) / 60_000).toBeCloseTo(40 / 6, 0);
});

test('only people who are free, do this and work there are asked', async () => {
  const s = await scene({ mode: 'client_home' });
  // The first one works both ways; the others are asked for a home visit.
  const good = await s.neighbour(1);
  const notMobile = await s.neighbour(1, 4500, 'pro_place');
  const busy = await s.neighbour(1);
  await t.fixtures.booking({
    clientId: s.client.userId,
    hairdresserId: busy.id,
    hairstyleId: s.braids,
    placeId: busy.placeId,
    startsAt: '2030-01-07T09:00:00Z',
    status: 'accepted',
  });
  const inSalon = await s.neighbour(1);
  await t.fixtures.member((await t.fixtures.salon()).id, inSalon.id);
  const blocked = await s.neighbour(1);
  await t.sql`UPDATE users SET status = 'blocked' WHERE id = ${blocked.id}`;
  const closed = await s.neighbour(1);
  await t.sql`INSERT INTO calendar_days_off VALUES (${closed.calendarId}, '2030-01-07', '')`;
  const id = await s.book();
  await open(id);
  expect(Object.keys(await offers(id))).toEqual([good.id]);
  expect(notMobile.id).not.toBe(good.id);

  // The address stays hidden until the choice.
  const mine = await t.call('GET', 'me/search-offers', as(good.id));
  expect(mine.json()).toHaveLength(1);
  expect(mine.json()[0]).toMatchObject({
    reservationId: id,
    status: 'waiting',
    distanceKm: 1,
    timezone: 'Europe/Paris',
    client: { firstName: 'Ana' },
    travelFee: { amount: 500 },
    total: { amount: 5000 },
  });
  expect(mine.body).not.toContain('Secret');
  await answer(id, good.id, 'accept');
  const res = (await choose(s.client, id, good.id)).json();
  expect(res).toMatchObject({ mode: 'client_home', place: { label: '1 Secret Street' } });
});

test('ten offers at most are open; a decline gives the place to the next one', async () => {
  const s = await scene();
  const people = [];
  for (let i = 1; i <= 11; i++) people.push(await s.neighbour(i / 10));
  const [nearest, last] = [people[0], people[10]];
  if (!nearest || !last) throw new Error('missing people');
  const id = await s.book();
  await open(id);
  expect(Object.keys(await offers(id))).toHaveLength(10);
  expect(await offers(id)).not.toHaveProperty(last.id);
  await answer(id, nearest.id, 'decline');
  expect(await offers(id)).toMatchObject({ [nearest.id]: 'declined', [last.id]: 'waiting' });
  // Never asked again.
  await jobs.run(widenSearch, { reservationId: id, radiusKm: 30 });
  expect(await offers(id)).toMatchObject({ [nearest.id]: 'declined' });
  expect((await answer(id, nearest.id, 'accept')).json().code).toBe('search.already_answered');
});

test('someone who already has three open offers is left alone', async () => {
  const s = await scene();
  const popular = await s.neighbour(1);
  const ids = [];
  for (const startsAt of [
    MONDAY_9,
    '2030-01-14T08:00:00Z',
    '2030-01-21T08:00:00Z',
    '2030-01-28T08:00:00Z',
  ]) {
    const id = await s.book({ startsAt });
    await open(id);
    ids.push(id);
  }
  const asked = await Promise.all(ids.map(async (id) => popular.id in (await offers(id))));
  expect(asked).toEqual([true, true, true, false]);
});

test('the first hairdresser answers in time: the search ends and the others are told', async () => {
  const s = await scene();
  const other = await s.neighbour(1);
  const id = await s.book();
  await open(id);
  await answer(id, other.id, 'accept');
  expect((await t.call('POST', `reservations/${id}/accept`, as(s.first.id))).statusCode).toBe(200);
  expect(await search(s.client, id)).toMatchObject({ isOpen: false, outcome: 'original_answered' });
  expect(await kinds(other.id)).toEqual(['offer_received', 'search_closed']);
  expect((await choose(s.client, id, other.id)).json().code).toBe('search.closed');
});

test('two clients choose the same person for the same time: one gets the booking', async () => {
  const [a, b] = [await scene(), await scene()];
  const shared = await a.neighbour(1);
  await t.fixtures.service(shared.id, b.braids);
  const [first, second] = [await a.book(), await b.book()];
  await open(first);
  await open(second);
  await answer(first, shared.id, 'accept');
  // The API refuses to promise the same time twice, so the second yes is written directly.
  expect((await answer(second, shared.id, 'accept')).json().code).toBe('reservation.overlap');
  await t.sql`UPDATE search_offers SET status = 'accepted', answered_at = now()
    WHERE reservation_id = ${second} AND hairdresser_id = ${shared.id}`;
  const results = await Promise.all([
    choose(a.client, first, shared.id),
    choose(b.client, second, shared.id),
  ]);
  expect(results.map((res) => res.statusCode).toSorted()).toEqual([200, 409]);
  const live = await t.sql`SELECT 1 FROM reservations
    WHERE hairdresser_id = ${shared.id} AND status = 'accepted'`;
  expect(live).toHaveLength(1);
});

test('the first hairdresser accepts while the client chooses: exactly one booking stands', async () => {
  const s = await scene();
  const other = await s.neighbour(1);
  const id = await s.book();
  await open(id);
  await answer(id, other.id, 'accept');
  const [accepted, chosen] = await Promise.all([
    t.call('POST', `reservations/${id}/accept`, as(s.first.id)),
    choose(s.client, id, other.id),
  ]);
  expect([accepted.statusCode, chosen.statusCode].toSorted()).toEqual([200, 409]);
  const live = await t.sql`SELECT 1 FROM reservations
    WHERE client_id = ${s.client.userId} AND status = 'accepted'`;
  expect(live).toHaveLength(1);
});

test('the chosen person was booked in between: the client picks someone else', async () => {
  const s = await scene();
  const [taken, free] = [await s.neighbour(1), await s.neighbour(2)];
  const id = await s.book();
  await open(id);
  await answer(id, taken.id, 'accept');
  await answer(id, free.id, 'accept');
  await t.fixtures.booking({
    clientId: s.client.userId,
    hairdresserId: taken.id,
    hairstyleId: s.braids,
    placeId: taken.placeId,
    startsAt: MONDAY_9,
    status: 'accepted',
  });
  expect((await choose(s.client, id, taken.id)).json().code).toBe('search.offer_unavailable');
  expect((await search(s.client, id)).offers).toHaveLength(1);
  expect((await choose(s.client, id, free.id)).statusCode).toBe(200);
});

test('nobody around, time over, client stops or cancels: each has its outcome', async () => {
  const alone = await scene();
  const nobody = await alone.book();
  await open(nobody);
  expect(await search(alone.client, nobody)).toMatchObject({ isOpen: true });
  await jobs.run(widenSearch, { reservationId: nobody, radiusKm: 30 });
  expect(await search(alone.client, nobody)).toMatchObject({ outcome: 'nobody_found' });
  expect(await kinds(alone.client.userId)).toEqual(['search_closed']);

  const s = await scene();
  const other = await s.neighbour(1);
  const late = await s.book();
  await open(late);
  await answer(late, other.id, 'accept');
  await jobs.run(closeSearch, { reservationId: late });
  expect(await search(s.client, late)).toMatchObject({ isOpen: true });
  await t.sql`UPDATE reservation_searches SET started_at = '2020-01-01', search_until = '2020-01-02'
    WHERE reservation_id = ${late}`;
  expect((await choose(s.client, late, other.id)).json().code).toBe('search.closed');
  await jobs.run(closeSearch, { reservationId: late });
  expect(await search(s.client, late)).toMatchObject({ outcome: 'expired' });

  const stopped = await s.book({ startsAt: '2030-01-14T08:00:00Z' });
  await open(stopped);
  const stop = () => t.call('POST', `reservations/${stopped}/search/stop`, s.client);
  expect((await stop()).statusCode).toBe(204);
  expect((await stop()).json().code).toBe('search.closed');
  expect(await search(s.client, stopped)).toMatchObject({ outcome: 'cancelled' });

  const cancelled = await s.book({ startsAt: '2030-01-21T08:00:00Z' });
  await open(cancelled);
  await t.call('POST', `reservations/${cancelled}/cancel`, s.client, {});
  expect(await search(s.client, cancelled)).toMatchObject({ outcome: 'cancelled' });
});

test('a refused booking gets its coupon back when the search finds nobody', async () => {
  const s = await scene();
  const code = uuidv7();
  await t.sql`INSERT INTO coupons (id, code, client_id, discount_type, discount_value, valid_from, valid_until)
    VALUES (${code}, ${code}, ${s.client.userId}, 'percentage', 10, '2020-01-01', '2040-01-01')`;
  const id = await s.book({ couponCode: code });
  await t.call('POST', `reservations/${id}/refuse`, as(s.first.id));
  const used = () => t.sql`SELECT 1 FROM coupon_redemptions WHERE coupon_id = ${code}`;
  expect(await used()).toHaveLength(1);
  await open(id);
  await jobs.run(widenSearch, { reservationId: id, radiusKm: 30 });
  expect(await used()).toHaveLength(0);
});

test('bookings at a salon and private hairstyles are never offered to others', async () => {
  const s = await scene();
  await t.sql`UPDATE hairstyles SET is_official = false WHERE id = ${s.braids}`;
  expect(await planned(await s.book())).toEqual([]);
  const salon = await t.fixtures.salon();
  const staff = await t.fixtures.hairdresser();
  await t.fixtures.member(salon.id, staff.id);
  const official = await t.fixtures.hairstyle('Salon braids');
  await t.fixtures.salonService(salon.id, official, [staff.id]);
  const body = { hairstyleId: official, salonId: salon.id, startsAt: MONDAY_9, mode: 'pro_place' };
  const res = await t.call('POST', 'reservations', s.client, body);
  expect(res.statusCode).toBe(201);
  expect(await planned(res.json().id)).toEqual([]);
});

test('strangers see and touch nothing', async () => {
  const s = await scene();
  const other = await s.neighbour(1);
  const id = await s.book();
  await open(id);
  const stranger = { userId: await t.fixtures.user('client'), role: 'client' } as const;
  expect((await t.call('GET', `reservations/${id}/search`, stranger)).statusCode).toBe(404);
  expect((await choose(stranger, id, other.id)).statusCode).toBe(404);
  expect((await answer(id, s.first.id, 'accept')).statusCode).toBe(404);
  expect((await t.call('GET', `reservations/${id}/search`, as(s.first.id))).statusCode).toBe(403);
  expect((await choose(s.client, id, other.id)).json().code).toBe('search.offer_unavailable');
  expect((await t.call('GET', 'me/search-offers')).statusCode).toBe(401);
  expect((await t.call('GET', 'me/search-offers', s.client)).statusCode).toBe(403);
  const bad = await t.call('POST', `reservations/${id}/search/choose`, s.client, {});
  expect(bad.statusCode).toBe(422);
});
