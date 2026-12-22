import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
beforeAll(async () => {
  t = await startTestApp();
});
afterAll(() => t.stop());

type As = NonNullable<Parameters<typeof t.call>[2]>;
async function scene() {
  const salon = await t.fixtures.salon({ name: 'Old name' });
  const owner: As = { userId: salon.ownerId, role: 'salon_owner' };
  const pro = await t.fixtures.hairdresser();
  await t.fixtures.member(salon.id, pro.id);
  const member: As = { userId: pro.id, role: 'hairdresser' };
  const change = (body: object, as: As = owner) => t.call('PUT', `salons/${salon.id}`, as, body);
  return { salon, owner, member, change };
}
async function uploaded(as: As, mimeType = 'image/webp'): Promise<string> {
  const res = await t.call('POST', 'files/uploads', as, { mimeType, sizeBytes: 5 });
  const { fileId, uploadUrl } = res.json();
  const headers = { 'content-type': mimeType };
  expect((await fetch(uploadUrl, { method: 'PUT', body: 'hello', headers })).status).toBe(200);
  return fileId;
}
const place = { label: '2 rue Neuve, Lyon', latitude: 45.76, longitude: 4.84, countryCode: 'FR' };

test('the owner and the team see their salon, even when it is suspended', async () => {
  const { salon, owner, member } = await scene();
  await t.sql`UPDATE salons SET status = 'suspended' WHERE id = ${salon.id}`;
  const mine = await t.call('GET', 'me/salon', owner);
  expect(mine.statusCode).toBe(200);
  expect(mine.json()).toMatchObject({
    id: salon.id,
    name: 'Old name',
    status: 'suspended',
    logoUrl: null,
    place: { id: salon.placeId },
    access: { isOwner: true, role: null, memberStatus: null },
  });
  expect(mine.json().openingHours[0]).toEqual({
    weekday: 'monday',
    startTime: '09:00',
    endTime: '12:00',
  });
  expect((await t.call('GET', 'me/salon', member)).json()).toMatchObject({
    id: salon.id,
    access: { isOwner: false, role: 'stylist', memberStatus: 'active' },
  });
  const alone: As = { userId: (await t.fixtures.hairdresser()).id, role: 'hairdresser' };
  expect((await t.call('GET', 'me/salon', alone)).statusCode).toBe(404);
  expect((await t.call('GET', 'me/salon')).statusCode).toBe(401);
  const client: As = { userId: await t.fixtures.user('client'), role: 'client' };
  expect((await t.call('GET', 'me/salon', client)).statusCode).toBe(403);
});

test('the owner changes only what they send', async () => {
  const { change } = await scene();
  const res = await change({ name: ' New name ', place });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({
    name: 'New name',
    description: 'Nice salon',
    phone: '+33100000000',
    place: { label: place.label, timezone: 'Europe/Paris' },
  });
});

test('pictures are set, replaced and removed', async () => {
  const { owner, member, change } = await scene();
  const [logo, cover, next] = [await uploaded(owner), await uploaded(owner), await uploaded(owner)];
  const first = (await change({ logoFileId: logo, coverFileId: cover })).json();
  expect(first.logoUrl).toContain(logo);
  const second = (await change({ logoFileId: next, coverFileId: cover })).json();
  expect(second.logoUrl).toContain(next);
  expect(second.coverUrl).toContain(cover);
  expect((await change({ coverFileId: null })).json()).toMatchObject({
    logoUrl: second.logoUrl,
    coverUrl: null,
  });
  const released = await t.sql`SELECT data->>'fileId' AS id FROM pgboss.job
    WHERE name = 'file.remove_unused' AND start_after <= now() + interval '1 minute'
      AND data->>'fileId' IN (${logo}, ${cover}, ${next}) ORDER BY id`;
  expect(new Set(released.map((row) => row.id))).toEqual(new Set([logo, cover]));
  expect((await change({ logoFileId: await uploaded(member) })).statusCode).toBe(404);
  const video = await uploaded(owner, 'video/mp4');
  expect((await change({ logoFileId: video })).json().code).toBe('file.wrong_type');
});

test('a salon stays with its currency', async () => {
  const { change } = await scene();
  const douala = { label: 'Douala', latitude: 4.05, longitude: 9.7, countryCode: 'CM' };
  expect((await change({ place: douala })).json().code).toBe('salon.currency_change');
  const nowhere = await change({ place: { ...douala, countryCode: 'XX' } });
  expect(nowhere.json().code).toBe('registration.country_unsupported');
});

test('only the owner changes a salon, with valid values', async () => {
  const [{ change, member }, other] = [await scene(), await scene()];
  expect((await change({ name: 'Mine' }, member)).statusCode).toBe(403);
  expect((await change({ name: 'Mine' }, other.owner)).statusCode).toBe(403);
  const unknown = await t.call('PUT', `salons/${uuidv7()}`, other.owner, { name: 'Mine' });
  expect(unknown.statusCode).toBe(404);
  for (const bad of [{}, { name: '' }, { phone: '0612' }, { email: 'nope' }]) {
    expect((await change(bad)).statusCode).toBe(422);
  }
});

test('the team adds to the gallery, within the plan of the owner', async () => {
  const { salon, owner, member } = await scene();
  const add = async (as: As, fileId?: string) =>
    t.call('POST', `salons/${salon.id}/gallery`, as, { fileId: fileId ?? (await uploaded(as)) });
  expect((await add(owner)).statusCode).toBe(201);
  const mine = await uploaded(member);
  const added = await add(member, mine);
  expect([added.statusCode, added.json().id]).toEqual([201, mine]);
  expect((await add(member, mine)).statusCode).toBe(201);
  expect((await t.get(`salons/${salon.id}/gallery`)).json().total).toBe(2);
  expect((await add(owner, mine)).statusCode).toBe(404);

  const plan = uuidv7();
  await t.sql`INSERT INTO plans (id, code, price, currency) VALUES (${plan}, ${plan}, 900, 'EUR')`;
  await t.sql`INSERT INTO plan_limits (plan_id, resource, max_amount) VALUES (${plan}, 'photos', 2)`;
  await t.sql`INSERT INTO billing_customers (user_id, stripe_customer_id)
    VALUES (${owner.userId}, ${owner.userId})`;
  await t.sql`INSERT INTO subscriptions (id, user_id, plan_id, stripe_subscription_id, status,
      current_period_start, current_period_end)
    VALUES (${uuidv7()}, ${owner.userId}, ${plan}, ${plan}, 'active', '2020-01-01', '2040-01-01')`;
  expect((await add(member)).json().code).toBe('plan.limit_reached');
  expect((await t.get(`salons/${salon.id}/gallery`)).json().total).toBe(2);

  await t.sql`UPDATE salon_members SET status = 'suspended' WHERE hairdresser_id = ${member.userId}`;
  expect((await add(member)).statusCode).toBe(403);
  expect((await add((await scene()).owner)).statusCode).toBe(403);
});
