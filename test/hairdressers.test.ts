import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

type TestApp = Awaited<ReturnType<typeof startTestApp>>;
let t: TestApp;

// A spot no other test file uses, so lists around it hold only the people below.
const spot = { latitude: -45, longitude: 30 };
const near = `latitude=${spot.latitude}&longitude=${spot.longitude}`;
let braids: string;
let twists: string;
let ada: { id: string; placeId: string; calendarId: string };
let bea: typeof ada;
let cleo: typeof ada;
let staff: typeof ada;
let salon: { id: string; placeId: string };
let adaBraids: string;

const list = async (query: string) => {
  const res = await t.get(`hairdressers?${near}&${query}`);
  expect(res.statusCode).toBe(200);
  return res.json();
};
const names = (body: { items: { firstName: string }[] }) => body.items.map((i) => i.firstName);

beforeAll(async () => {
  t = await startTestApp();
  const f = t.fixtures;
  braids = await f.hairstyle('Braids H');
  twists = await f.hairstyle('Twists H');
  // About 0, 5.6 and 11.1 km from the spot.
  ada = await f.hairdresser({ firstName: 'Ada', ...spot, createdAt: '2026-01-01' });
  bea = await f.hairdresser({
    firstName: 'Bea',
    ...spot,
    latitude: -45.05,
    mode: 'both',
    createdAt: '2026-03-01',
  });
  cleo = await f.hairdresser({
    firstName: 'Cleo',
    ...spot,
    latitude: -45.1,
    mode: 'client_home',
    createdAt: '2026-02-01',
  });
  adaBraids = await f.service(ada.id, braids);
  await f.service(ada.id, twists, 3000);
  await f.service(bea.id, twists);
  await f.service(cleo.id, braids);

  const noService = await f.hairdresser({ firstName: 'NoService', ...spot });
  const noHours = await f.hairdresser({ firstName: 'NoHours', ...spot, hours: false });
  await f.service(noHours.id, braids);
  const blocked = await f.hairdresser({ firstName: 'Blocked', ...spot });
  await f.service(blocked.id, braids);
  await t.sql`UPDATE users SET status = 'blocked' WHERE id = ${blocked.id}`;
  expect(noService.id).toBeTruthy();

  salon = await f.salon({ name: 'Salon H', ...spot });
  staff = await f.hairdresser({ firstName: 'Staff', latitude: 10, longitude: 10 });
  await f.service(staff.id, twists);
  await f.member(salon.id, staff.id);
  await f.salonService(salon.id, braids, [staff.id]);

  const clientId = await f.user('client');
  const book = (who: typeof ada, rating?: number) =>
    f.booking({
      clientId,
      hairdresserId: who.id,
      hairstyleId: braids,
      placeId: who.placeId,
      ...(rating ? { rating } : {}),
    });
  await book(ada, 3);
  await book(ada, 4);
  await book(bea, 5);
  await book(cleo);
  await book(cleo);
  await book(cleo);
});

afterAll(() => t.stop());

test('browsing shows bookable independents only, with their details', async () => {
  const body = await list('sort=distance');
  expect(names(body)).toEqual(['Ada', 'Bea', 'Cleo']);
  expect(body).toMatchObject({ total: 3, hasNext: false });
  expect(body.items[0]).toEqual({
    id: ada.id,
    firstName: 'Ada',
    lastName: 'Ndiaye',
    avatarUrl: null,
    serviceMode: 'pro_place',
    travelFee: { amount: 500, currency: 'EUR' },
    place: {
      id: ada.placeId,
      label: 'Somewhere',
      latitude: -45,
      longitude: 30,
      timezone: 'Europe/Paris',
      countryCode: 'FR',
    },
    distanceKm: 0,
    hasPaidPlan: false,
    rating: { average: 3.5, count: 2 },
    completedReservations: 2,
    joinedAt: '2026-01-01T00:00:00.000Z',
    salon: null,
    serviceCount: 2,
    services: [
      {
        id: adaBraids,
        hairstyleId: braids,
        name: 'Braids H',
        price: { amount: 4500, currency: 'EUR' },
        durationMinutes: 90,
        images: [],
      },
      expect.objectContaining({ name: 'Twists H', price: { amount: 3000, currency: 'EUR' } }),
    ],
  });
  expect(body.items[1].distanceKm).toBeCloseTo(5.6, 1);
});

test('the radius, service mode, rating and hairstyle narrow the list', async () => {
  expect(names(await list('sort=distance&radiusKm=6'))).toEqual(['Ada', 'Bea']);
  expect(names(await list('sort=distance&mode=client_home'))).toEqual(['Bea', 'Cleo']);
  expect(names(await list('sort=distance&mode=pro_place'))).toEqual(['Ada', 'Bea']);
  expect(names(await list('minRating=4'))).toEqual(['Bea']);
  expect((await list('countryCode=CM')).total).toBe(0);
  const withBraids = await list(`sort=distance&hairstyleId=${braids}`);
  expect(names(withBraids)).toEqual(['Ada', 'Cleo']);
  expect(withBraids.items[0].services).toHaveLength(1);
});

test('lists are sorted by rating, bookings, date and recommendation, and paged', async () => {
  expect(names(await list('sort=rating'))).toEqual(['Bea', 'Ada', 'Cleo']);
  expect(names(await list('sort=popular'))).toEqual(['Cleo', 'Ada', 'Bea']);
  expect(names(await list('sort=newest'))).toEqual(['Bea', 'Cleo', 'Ada']);

  const plan = uuidv7();
  await t.sql`INSERT INTO plans (id, code, price, currency) VALUES (${plan}, ${plan}, 1999, 'EUR')`;
  await t.sql`INSERT INTO billing_customers (user_id, stripe_customer_id) VALUES (${bea.id}, ${`cus_${plan}`})`;
  await t.sql`INSERT INTO subscriptions (id, user_id, plan_id, stripe_subscription_id, status,
      current_period_start, current_period_end)
    VALUES (${uuidv7()}, ${bea.id}, ${plan}, ${`sub_${plan}`}, 'active', now(), now() + interval '1 day')`;
  const { items } = await list('');
  expect(names({ items })).toEqual(['Bea', 'Cleo', 'Ada']);
  expect(items.map((item: { hasPaidPlan: boolean }) => item.hasPaidPlan)).toEqual([
    true,
    false,
    false,
  ]);

  const page = await list('sort=distance&limit=1&offset=1');
  expect(names(page)).toEqual(['Bea']);
  expect(page).toMatchObject({ total: 3, hasNext: true });
});

test('availableOn follows weekly hours, special hours, days off and approved time off', async () => {
  const on = async (date: string) => names(await list(`sort=distance&availableOn=${date}`));
  // 2027-03-01 is a Monday, 2027-03-03 a Wednesday.
  expect(await on('2027-03-01')).toEqual(['Ada', 'Bea', 'Cleo']);
  expect(await on('2027-03-03')).toEqual([]);
  await t.sql`INSERT INTO calendar_special_hours (calendar_id, on_date, start_time, end_time)
    VALUES (${ada.calendarId}, '2027-03-03', '10:00', '12:00')`;
  expect(await on('2027-03-03')).toEqual(['Ada']);
  await t.sql`INSERT INTO calendar_days_off (calendar_id, on_date) VALUES (${bea.calendarId}, '2027-03-01')`;
  for (const [status, from] of [
    ['approved', '2027-02-28'],
    ['pending', '2027-03-08'],
  ] as const) {
    await t.sql`INSERT INTO time_off (id, hairdresser_id, type, from_date, to_date, status)
      VALUES (${uuidv7()}, ${cleo.id}, 'vacation', ${from}, ${from}::date + 1, ${status})`;
  }
  expect(await on('2027-03-01')).toEqual(['Ada']);
  expect(await on('2027-03-08')).toEqual(['Ada', 'Bea', 'Cleo']);
});

test('a search by name also finds people who cannot be booked yet, never blocked ones', async () => {
  expect(names(await list('search=noserv'))).toEqual(['NoService']);
  expect(names(await list(`search=${encodeURIComponent('ada ndi')}`))).toEqual(['Ada']);
  expect(names(await list('search=blocked'))).toEqual([]);
});

test('salon staff appear on request, at the salon, with the salon services', async () => {
  const team = await list(`salonId=${salon.id}`);
  expect(names(team)).toEqual(['Staff']);
  expect(team.items[0]).toMatchObject({
    salon: { id: salon.id, name: 'Salon H' },
    place: { id: salon.placeId },
    services: [
      { name: 'Braids H', price: { amount: 6500, currency: 'EUR' }, durationMinutes: 150 },
    ],
  });
  const all = await list(`sort=distance&hairstyleId=${braids}&includeSalonStaff=true`);
  expect(names(all).sort()).toEqual(['Ada', 'Cleo', 'Staff']);
});

test('a bad query is a validation problem', async () => {
  const bad = ['latitude=1', 'sort=distance', 'sort=nope', 'radiusKm=0', 'availableOn=tomorrow'];
  for (const query of [...bad, 'hairstyleId=12', 'minRating=6']) {
    const res = await t.get(`hairdressers?${query}`);
    expect([query, res.statusCode]).toEqual([query, 422]);
    expect(res.json().code).toBe('common.validation_failed');
  }
});

test('a profile has the bio, hours and every service, and no contact details', async () => {
  const res = await t.get(`hairdressers/${ada.id}`);
  expect(res.statusCode).toBe(200);
  const body = res.json();
  expect(body).toMatchObject({
    id: ada.id,
    bio: 'Bio',
    language: 'fr',
    bookable: true,
    rating: { average: 3.5, count: 2 },
    weeklyHours: [
      { weekday: 'monday', startTime: '09:00', endTime: '12:00' },
      { weekday: 'monday', startTime: '13:00', endTime: '18:00' },
      { weekday: 'tuesday', startTime: '09:00', endTime: '12:00' },
    ],
  });
  expect(body.services).toHaveLength(2);
  expect(body).not.toHaveProperty('email');
  expect(body).not.toHaveProperty('phone');
});

test('a profile is not found when unknown, blocked, or in a closed salon', async () => {
  const f = t.fixtures;
  const blocked = await f.hairdresser();
  await t.sql`UPDATE users SET status = 'blocked' WHERE id = ${blocked.id}`;
  const closed = await f.salon();
  const member = await f.hairdresser();
  await f.member(closed.id, member.id);
  expect((await t.get(`hairdressers/${member.id}`)).statusCode).toBe(200);
  await t.sql`UPDATE salons SET status = 'closed' WHERE id = ${closed.id}`;
  for (const id of [uuidv7(), blocked.id, member.id]) {
    const res = await t.get(`hairdressers/${id}`);
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe('common.not_found');
  }
  expect((await t.get('hairdressers/12')).statusCode).toBe(422);
});

test('a suspension that has ended no longer hides the profile', async () => {
  const { id } = await t.fixtures.hairdresser();
  await t.sql`UPDATE users SET status = 'suspended', suspended_until = now() + interval '1 day' WHERE id = ${id}`;
  expect((await t.get(`hairdressers/${id}`)).statusCode).toBe(404);
  await t.sql`UPDATE users SET suspended_until = now() - interval '1 day' WHERE id = ${id}`;
  expect((await t.get(`hairdressers/${id}`)).statusCode).toBe(200);
});

test('one service is read with its description, only from its own hairdresser', async () => {
  const res = await t.get(`hairdressers/${ada.id}/services/${adaBraids}`);
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({
    id: adaBraids,
    hairdresserId: ada.id,
    name: 'Braids H',
    description: 'Described',
    price: { amount: 4500, currency: 'EUR' },
  });
  expect((await t.get(`hairdressers/${bea.id}/services/${adaBraids}`)).statusCode).toBe(404);
  expect((await t.get(`hairdressers/${ada.id}/services/nope`)).statusCode).toBe(422);
});
