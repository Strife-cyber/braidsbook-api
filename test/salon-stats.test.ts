import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { Clock } from '../src/common/clock/clock.js';
import { startTestApp } from './support/fixtures.js';

// The fixture calendar: Monday 9-12 and 13-18, Tuesday 9-12, in Paris. A booking lasts 60 minutes
// and costs 45.00.
let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
let restoreClock: () => void;
beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Salon counted braids');
  const clock = t.app.get(Clock);
  const real = clock.now;
  restoreClock = () => {
    clock.now = real;
  };
  // Monday 14 May 2029, 11:30 in Paris.
  clock.now = () => new Date('2029-05-14T09:30:00Z');
});
afterAll(async () => {
  restoreClock();
  await t.stop();
});

const euros = (amount: number) => ({ amount, currency: 'EUR' });

async function scene() {
  const salon = await t.fixtures.salon();
  const [awa, zoe, gone] = [
    await t.fixtures.hairdresser({ firstName: 'Awa' }),
    await t.fixtures.hairdresser({ firstName: 'Zoe' }),
    await t.fixtures.hairdresser({ firstName: 'Gone' }),
  ];
  await t.fixtures.member(salon.id, awa.id);
  await t.fixtures.member(salon.id, zoe.id);
  const [loyal, fresh] = [
    await t.fixtures.user('client', 'Loyal', 'One'),
    await t.fixtures.user('client', 'Fresh', 'Two'),
  ];
  const add = (
    clientId: string,
    hairdresserId: string,
    startsAt: string,
    more: { status?: string; rating?: number; salonId?: string } = {},
  ) =>
    t.fixtures.booking({
      clientId,
      hairdresserId,
      hairstyleId: braids,
      placeId: salon.placeId,
      salonId: salon.id,
      startsAt,
      reviewedAt: '2029-05-12',
      ...more,
    });
  await add(loyal, awa.id, '2029-04-10T08:00:00Z');
  // 30 April 22:30 UTC is already 1 May in Paris.
  await add(loyal, awa.id, '2029-04-30T22:30:00Z', { rating: 4 });
  await add(loyal, gone.id, '2029-05-07T08:00:00Z');
  await add(loyal, awa.id, '2029-05-13T08:00:00Z', { status: 'cancelled' });
  // Today: one going on, one to come, one waiting for an answer, one refused.
  const running = await add(fresh, awa.id, '2029-05-14T09:00:00Z', { status: 'accepted' });
  const next = await add(loyal, awa.id, '2029-05-14T12:00:00Z', { status: 'accepted' });
  const waiting = await add(fresh, awa.id, '2029-05-14T14:00:00Z', { status: 'pending' });
  await add(loyal, awa.id, '2029-05-14T15:00:00Z', { status: 'refused' });
  // Awa's own client, not one of the salon.
  await t.fixtures.booking({
    clientId: fresh,
    hairdresserId: awa.id,
    hairstyleId: braids,
    placeId: awa.placeId,
    startsAt: '2029-05-02T08:00:00Z',
  });
  const read = (
    path: string,
    as = salon.ownerId,
    role: 'salon_owner' | 'hairdresser' = 'salon_owner',
  ) => t.call('GET', `salons/${salon.id}/${path}`, { userId: as, role });
  return { salon, awa, zoe, gone, running, next, waiting, read };
}

test('the dashboard tells how today goes, next to other days', async () => {
  const { salon, awa, zoe, next, waiting, read } = await scene();
  await t.sql`INSERT INTO time_off (id, hairdresser_id, type, from_date, to_date, status, reviewed_by)
    VALUES (${uuidv7()}, ${zoe.id}, 'vacation', '2029-05-14', '2029-05-15', 'approved', ${salon.ownerId})`;
  const res = await read('dashboard/summary');
  expect(res.statusCode).toBe(200);
  const { upcoming, hairdressers, ...summary } = res.json();
  expect(summary).toEqual({
    date: '2029-05-14',
    timezone: 'Europe/Paris',
    today: {
      reservations: 3,
      revenue: euros(4500),
      newClients: 1,
      byStatus: expect.objectContaining({ accepted: 2, pending: 1, refused: 1, completed: 0 }),
      expectedRevenue: euros(9000),
      workingMinutes: 480,
      bookedMinutes: 180,
    },
    yesterday: { reservations: 0, revenue: euros(0), newClients: 0 },
    sameDayLastWeek: { reservations: 1, revenue: euros(4500), newClients: 0 },
    week: { reservations: 3, revenue: euros(4500), newClients: 1 },
    month: { reservations: 5, revenue: euros(13500), newClients: 1 },
    clients: 2,
    rating: { average: 4, count: 1 },
    team: { active: 2, total: 2 },
  });
  expect(upcoming.map((one: { id: string }) => one.id)).toEqual([next, waiting]);
  expect(hairdressers).toMatchObject([
    {
      id: awa.id,
      state: 'busy',
      reservations: 3,
      revenue: euros(4500),
      next: { startsAt: '2029-05-14T12:00:00.000Z', clientName: 'Loyal One' },
    },
    { id: zoe.id, state: 'away', reservations: 0, revenue: euros(0), next: null },
  ]);
});

test('someone without a client is available during their hours, and off after', async () => {
  const { salon, awa, zoe, running, read } = await scene();
  await t.sql`UPDATE reservations SET status = 'cancelled' WHERE id = ${running}`;
  await t.sql`INSERT INTO calendar_days_off (calendar_id, on_date)
    SELECT calendar_id, '2029-05-14' FROM hairdressers WHERE user_id = ${zoe.id}`;
  const states = (await read('dashboard/summary')).json().hairdressers;
  expect(states).toMatchObject([
    { id: awa.id, state: 'available' },
    { id: zoe.id, state: 'off' },
  ]);
  expect(salon.id).toBeTruthy();
});

test('the stats of a month, by day and by hairdresser', async () => {
  const { awa, zoe, gone, read } = await scene();
  const res = await read('stats');
  expect(res.statusCode).toBe(200);
  const { timeline, hairdressers, ...numbers } = res.json();
  expect(numbers).toMatchObject({
    period: { type: 'month', from: '2029-05-01', to: '2029-05-31' },
    revenue: { total: euros(13500), previous: euros(4500), trendPercent: 200 },
    reservations: { total: 7 },
    clients: { total: 2, recurring: 1, new: 1 },
    rating: { average: 4, count: 1 },
    topServices: [{ hairstyleId: braids, count: 3 }],
  });
  expect(numbers.upcoming).toBeUndefined();
  expect(timeline).toHaveLength(31);
  expect(timeline[0]).toEqual({ date: '2029-05-01', reservations: 1, revenue: euros(4500) });
  expect(timeline[1]).toEqual({ date: '2029-05-02', reservations: 0, revenue: euros(0) });
  expect(timeline[13]).toEqual({ date: '2029-05-14', reservations: 3, revenue: euros(4500) });
  const row = (id: string, reservations: number, amount: number, previous: number) => ({
    id,
    reservations,
    revenue: euros(amount),
    previousRevenue: euros(previous),
  });
  expect(hairdressers).toMatchObject([
    { ...row(awa.id, 2, 9000, 4500), trendPercent: 100, rating: { average: 4, count: 1 } },
    { ...row(gone.id, 1, 4500, 0), trendPercent: null },
    { ...row(zoe.id, 0, 0, 0), rating: { average: null, count: 0 } },
  ]);

  const year = (await read('stats?period=year')).json();
  expect(year.timeline).toHaveLength(12);
  expect(year.timeline[3]).toEqual({ date: '2029-04-01', reservations: 1, revenue: euros(4500) });
  expect(year.timeline[4]).toMatchObject({ date: '2029-05-01', revenue: euros(13500) });
});

test('an empty salon gets zeros', async () => {
  const salon = await t.fixtures.salon();
  const as = { userId: salon.ownerId, role: 'salon_owner' } as const;
  const summary = await t.call('GET', `salons/${salon.id}/dashboard/summary`, as);
  expect(summary.json()).toMatchObject({
    today: { reservations: 0, workingMinutes: 0 },
    clients: 0,
    rating: { average: null, count: 0 },
    team: { active: 0, total: 0 },
    hairdressers: [],
    upcoming: [],
  });
  const stats = await t.call('GET', `salons/${salon.id}/stats?period=week`, as);
  expect(stats.json()).toMatchObject({ revenue: { total: euros(0) }, hairdressers: [] });
  expect(stats.json().timeline).toHaveLength(7);
});

test('for the owner of this salon only', async () => {
  const { awa, read } = await scene();
  const other = await t.fixtures.salon();
  for (const path of ['dashboard/summary', 'stats']) {
    expect((await read(path, awa.id, 'hairdresser')).statusCode).toBe(403);
    expect((await read(path, other.ownerId)).statusCode).toBe(403);
    const unknown = await t.call('GET', `salons/${uuidv7()}/${path}`, {
      userId: other.ownerId,
      role: 'salon_owner',
    });
    expect(unknown.statusCode).toBe(404);
  }
  expect((await read('stats?period=decade')).statusCode).toBe(422);
});
