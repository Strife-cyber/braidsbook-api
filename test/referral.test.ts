import 'reflect-metadata';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { completeReservation } from '../src/booking/reservation-jobs.js';
import { JobService } from '../src/jobs/jobs.service.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;

beforeAll(async () => {
  t = await startTestApp();
});
afterAll(() => t.stop());

const client = async () => ({ userId: await t.fixtures.user('client'), role: 'client' }) as const;
type Client = Awaited<ReturnType<typeof client>>;
const read = async (who: Client) => (await t.call('GET', 'me/referral', who)).json();

test('the sponsor is rewarded once, for the first completed booking', async () => {
  const [sponsor, referred] = [await client(), await client()];
  const mine = await read(sponsor);
  expect(mine).toMatchObject({ referredCount: 0, rewardedCount: 0 });
  expect((await read(sponsor)).code).toBe(mine.code);
  await t.sql`INSERT INTO referrals (referred_id, sponsor_id)
    VALUES (${referred.userId}, ${sponsor.userId})`;
  expect(await read(sponsor)).toMatchObject({ referredCount: 1, rewardedCount: 0 });

  const pro = await t.fixtures.hairdresser();
  const hairstyleId = await t.fixtures.hairstyle('Referred braids');
  const ids = await Promise.all(
    ['2025-05-01T08:00:00Z', '2025-05-02T08:00:00Z'].map((startsAt) =>
      t.fixtures.booking({
        clientId: referred.userId,
        hairdresserId: pro.id,
        hairstyleId,
        placeId: pro.placeId,
        status: 'accepted',
        startsAt,
      }),
    ),
  );
  // Both at the same moment: only one of them is the first.
  const jobs = t.app.get(JobService);
  await Promise.all(ids.map((reservationId) => jobs.run(completeReservation, { reservationId })));
  expect(await read(sponsor)).toMatchObject({ referredCount: 1, rewardedCount: 1 });
  const points = async (who: Client) => (await t.call('GET', 'me/loyalty', who)).json().points;
  expect([await points(sponsor), await points(referred)]).toEqual([20, 20]);
});

test('anyone can check a code; an unknown one is simply not valid', async () => {
  const { code } = await read(await client());
  expect((await t.get(`referral-codes/${code.toLowerCase()}`)).json()).toEqual({ isValid: true });
  const unknown = await t.get('referral-codes/NOSUCH12');
  expect([unknown.statusCode, unknown.json()]).toEqual([200, { isValid: false }]);
  expect((await t.get(`referral-codes/${'A'.repeat(33)}`)).statusCode).toBe(422);
});

test('two first reads at once give one code', async () => {
  const who = await client();
  const [a, b] = await Promise.all([read(who), read(who)]);
  expect(a.code).toBe(b.code);
});

test('only clients have a code', async () => {
  const hairdresser = {
    userId: await t.fixtures.user('hairdresser'),
    role: 'hairdresser',
  } as const;
  expect((await t.call('GET', 'me/referral', hairdresser)).statusCode).toBe(403);
  expect((await t.call('GET', 'me/referral')).statusCode).toBe(401);
});
