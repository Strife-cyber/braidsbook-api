import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Proposed braids');
});
afterAll(() => t.stop());

type As = NonNullable<Parameters<typeof t.call>[2]>;
type Method = Parameters<typeof t.call>[0];
const EUR = (amount: number) => ({ amount, currency: 'EUR' });
const terms = (price: number, durationMinutes = 120) => ({ price: EUR(price), durationMinutes });
const own = (name: string) => ({ hairstyle: { name }, ...terms(3000, 60) });

async function scene() {
  const salon = await t.fixtures.salon({ name: 'Chez Idées' });
  const owner: As = { userId: salon.ownerId, role: 'salon_owner' };
  const hire = async (firstName: string): Promise<As> => {
    const { id } = await t.fixtures.hairdresser({ firstName, lastName: 'Ba' });
    await t.fixtures.member(salon.id, id);
    return { userId: id, role: 'hairdresser' };
  };
  const awa = await hire('Awa');
  const api = (method: Method, path: string, body?: object, as = owner) =>
    t.call(method, `salons/${salon.id}/${path}`, as, body);
  const propose = (body: object, as = awa) => api('POST', 'service-proposals', body, as);
  const waiting = async (as = owner) =>
    (await api('GET', 'service-proposals', undefined, as)).json();
  return { salon, owner, hire, awa, api, propose, waiting };
}
const noticesOf = async (userId: string) =>
  (
    await t.sql`SELECT data->'notice' AS notice FROM pgboss.job WHERE name = 'account.notice'
      AND data->>'userId' = ${userId} AND data->>'channel' = 'push' ORDER BY created_on`
  ).map((row) => row.notice);
const hairstyleExists = async (id: string) =>
  (await t.sql`SELECT 1 FROM hairstyles WHERE id = ${id}`).length > 0;

async function upload(as: As): Promise<string> {
  const type = 'image/webp';
  const started = await t.call('POST', 'files/uploads', as, { mimeType: type, sizeBytes: 5 });
  const { fileId, uploadUrl } = started.json();
  await fetch(uploadUrl, { method: 'PUT', body: 'hello', headers: { 'content-type': type } });
  return fileId;
}

test('a new hairstyle is proposed, approved at another price, and becomes a service', async () => {
  const { salon, owner, awa, api, propose, waiting } = await scene();
  const fileId = await upload(awa);
  const sent = await propose({ ...own('Awa twist'), note: 'Asked every week', fileIds: [fileId] });
  expect(sent.statusCode).toBe(201);
  const proposal = sent.json();
  expect(proposal).toEqual({
    id: expect.any(String),
    hairdresser: { id: awa.userId, firstName: 'Awa', lastName: 'Ba', avatarUrl: null },
    hairstyle: {
      id: expect.any(String),
      name: 'Awa twist',
      description: '',
      type: 'other',
      isOfficial: false,
      images: [{ id: fileId, url: expect.any(String) }],
    },
    ...terms(3000, 60),
    note: 'Asked every week',
    current: null,
    createdAt: expect.any(String),
  });
  expect(await waiting()).toMatchObject({ items: [proposal], total: 1 });
  expect((await t.get(`salons/${salon.id}/services`)).json()).toEqual([]);

  const url = `service-proposals/${proposal.id}`;
  const approved = await api('POST', `${url}/approve`, { price: EUR(3500) });
  expect(approved.statusCode).toBe(200);
  const service = approved.json();
  expect(service).toMatchObject({
    name: 'Awa twist',
    ...terms(3500, 60),
    images: [{ id: fileId }],
    hairdressers: [{ id: awa.userId, ...terms(3500, 60) }],
  });
  expect((await waiting()).total).toBe(0);
  expect((await api('POST', `${url}/approve`, {})).statusCode).toBe(404);
  // The hairstyle is the owner's to edit now.
  const renamed = await api('PUT', `services/${service.id}`, own('House twist'));
  expect(renamed.json().name).toBe('House twist');
  expect(await noticesOf(owner.userId)).toEqual([
    { kind: 'service_proposed', name: 'Awa Ba', service: 'Awa twist', reason: 'Asked every week' },
  ]);
  expect(await noticesOf(awa.userId)).toEqual([
    { kind: 'service_approved', name: 'Chez Idées', service: 'Awa twist', reason: '' },
  ]);
});

test('a change concerns only the hairdresser who asked', async () => {
  const { salon, hire, awa, api, propose } = await scene();
  const zoe = await hire('Zoe');
  await t.fixtures.salonService(salon.id, braids, [awa.userId, zoe.userId]);
  const [before] = (await api('GET', 'services/manage')).json();
  const { price, durationMinutes } = before;
  const proposal = (await propose({ hairstyleId: braids, ...terms(8000, 200) })).json();
  // The fixture gives everyone a price of their own, apart from the one of the salon.
  expect(proposal.current).toEqual({ serviceId: before.id, ...terms(6500, 150) });
  const after = (await api('POST', `service-proposals/${proposal.id}/approve`, {})).json();
  expect(after).toMatchObject({ id: before.id, price, durationMinutes });
  const termsOf = Object.fromEntries(
    after.hairdressers.map((one: { id: string; price: object; durationMinutes: number }) => [
      one.id,
      { price: one.price, durationMinutes: one.durationMinutes },
    ]),
  );
  expect(termsOf).toEqual({
    [awa.userId]: terms(8000, 200),
    [zoe.userId]: terms(6500, 150),
  });
});

test('a refused or withdrawn hairstyle leaves nothing behind', async () => {
  const { awa, api, propose, waiting } = await scene();
  const [refused, withdrawn] = [
    (await propose(own('First idea'))).json(),
    (await propose(own('Second idea'))).json(),
  ];
  const reject = `service-proposals/${refused.id}/reject`;
  expect((await api('POST', reject, {})).statusCode).toBe(422);
  expect((await api('POST', reject, { reason: 'Too long' })).statusCode).toBe(204);
  const url = `service-proposals/${withdrawn.id}`;
  expect((await api('DELETE', url, undefined, awa)).statusCode).toBe(204);
  expect((await api('DELETE', url, undefined, awa)).statusCode).toBe(404);
  expect((await waiting(awa)).total).toBe(0);
  expect(await hairstyleExists(refused.hairstyle.id)).toBe(false);
  expect(await hairstyleExists(withdrawn.hairstyle.id)).toBe(false);
  expect(await noticesOf(awa.userId)).toMatchObject([
    { kind: 'service_rejected', service: 'First idea', reason: 'Too long' },
  ]);
});

test('one waiting proposal per hairstyle, also when sent twice at once', async () => {
  const { api, propose } = await scene();
  const sent = await Promise.all([propose(own('Same twist')), propose(own('SAME TWIST'))]);
  expect(sent.map((res) => res.statusCode).toSorted()).toEqual([201, 409]);
  expect((await propose({ hairstyleId: braids, ...terms(1) })).statusCode).toBe(201);
  const again = await propose({ hairstyleId: braids, ...terms(2) });
  expect(again.json().code).toBe('service.already_proposed');

  await api('POST', 'services', own('Taken twist'));
  expect((await propose(own('taken twist'))).json().code).toBe('service.already_offered');
});

test('approving is refused when the name was taken or the plan is full; the proposal stays', async () => {
  const { salon, api, propose, waiting } = await scene();
  const proposal = (await propose(own('Late twist'))).json();
  const approve = () => api('POST', `service-proposals/${proposal.id}/approve`, {});
  const taken = (await api('POST', 'services', own('Late twist'))).json();
  expect((await approve()).json().code).toBe('service.already_offered');
  await api('DELETE', `services/${taken.id}`);

  const plan = uuidv7();
  await t.sql`INSERT INTO plans (id, code, price, currency) VALUES (${plan}, ${plan}, 900, 'EUR')`;
  await t.sql`INSERT INTO plan_limits (plan_id, resource, max_amount) VALUES (${plan}, 'services', 0)`;
  await t.sql`INSERT INTO billing_customers (user_id, stripe_customer_id)
    VALUES (${salon.ownerId}, ${salon.ownerId})`;
  await t.sql`INSERT INTO subscriptions (id, user_id, plan_id, stripe_subscription_id, status,
      current_period_start, current_period_end)
    VALUES (${uuidv7()}, ${salon.ownerId}, ${plan}, ${plan}, 'active', '2020-01-01', '2040-01-01')`;
  expect((await approve()).json().code).toBe('plan.limit_reached');
  expect((await waiting()).total).toBe(1);
});

test('leaving the salon drops the proposals and their new hairstyles', async () => {
  const { awa, api, propose, waiting } = await scene();
  const proposal = (await propose(own('Farewell twist'))).json();
  await propose({ hairstyleId: braids, ...terms(1) });
  expect((await api('POST', 'leave', {}, awa)).statusCode).toBeLessThan(300);
  expect((await waiting()).total).toBe(0);
  expect(await hairstyleExists(proposal.hairstyle.id)).toBe(false);
  expect(await hairstyleExists(braids)).toBe(true);
});

test('who may propose, see and answer', async () => {
  const [mine, other] = [await scene(), await scene()];
  const zoe = await mine.hire('Zoe');
  const proposal = (await mine.propose(own('Private twist'))).json();
  const url = `service-proposals/${proposal.id}`;
  expect((await mine.waiting(zoe)).total).toBe(0);
  expect((await mine.waiting(mine.awa)).total).toBe(1);
  expect((await mine.api('DELETE', url, undefined, zoe)).statusCode).toBe(404);
  for (const as of [mine.awa, other.owner]) {
    expect((await mine.api('POST', `${url}/approve`, {}, as)).statusCode).toBe(403);
    expect((await mine.api('POST', `${url}/reject`, { reason: 'No' }, as)).statusCode).toBe(403);
  }
  expect((await mine.api('GET', 'service-proposals', undefined, other.owner)).statusCode).toBe(403);
  expect((await other.api('POST', `${url}/approve`, {})).statusCode).toBe(404);
  expect((await mine.propose(own('Outside'), other.awa)).statusCode).toBe(403);
  await t.sql`UPDATE salon_members SET status = 'suspended' WHERE hairdresser_id = ${zoe.userId}`;
  expect((await mine.propose(own('Suspended'), zoe)).statusCode).toBe(403);
});

test('invalid proposals are refused', async () => {
  const { propose } = await scene();
  const dollars = { ...own('Dollar twist'), price: { amount: 100, currency: 'CAD' } };
  expect((await propose(dollars)).json().code).toBe('registration.currency_mismatch');
  for (const bad of [
    terms(1),
    { ...own('Both'), hairstyleId: braids },
    { hairstyleId: braids, ...terms(1), fileIds: [uuidv7()] },
    { ...own('Short'), durationMinutes: 1 },
  ]) {
    expect((await propose(bad)).statusCode).toBe(422);
  }
  expect((await propose({ ...own('Ghost'), fileIds: [uuidv7()] })).statusCode).toBe(404);
  const unknown = await propose({ hairstyleId: uuidv7(), ...terms(1) });
  expect(unknown.json().code).toBe('registration.unknown_hairstyle');
});
