import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Salon braids');
});
afterAll(() => t.stop());

type As = NonNullable<Parameters<typeof t.call>[2]>;
type Method = Parameters<typeof t.call>[0];
const EUR = (amount: number) => ({ amount, currency: 'EUR' });
const terms = (price: number, durationMinutes = 120) => ({ price: EUR(price), durationMinutes });
const official = () => ({ hairstyleId: braids, ...terms(6000) });
const own = (name: string) => ({ hairstyle: { name }, ...terms(3000, 60) });

async function scene() {
  const salon = await t.fixtures.salon();
  const owner: As = { userId: salon.ownerId, role: 'salon_owner' };
  const hire = async (firstName: string, status = 'active') => {
    const { id } = await t.fixtures.hairdresser({ firstName });
    await t.fixtures.member(salon.id, id, status);
    return id;
  };
  const awa = await hire('Awa');
  const api = (method: Method, path: string, body?: object, as = owner) =>
    t.call(method, `salons/${salon.id}/${path}`, as, body);
  const add = async (body: object): Promise<{ id: string; hairstyleId: string }> =>
    (await api('POST', 'services', body)).json();
  return { salon, owner, hire, awa, member: { userId: awa, role: 'hairdresser' } as As, api, add };
}
const staffOf = (service: { hairdressers: { id: string; price: { amount: number } }[] }) =>
  Object.fromEntries(service.hairdressers.map((one) => [one.id, one.price.amount]));

test('a service is added, shown to the team, changed and removed', async () => {
  const { salon, member, api } = await scene();
  const created = await api('POST', 'services', official());
  expect(created.statusCode).toBe(201);
  const service = created.json();
  expect(service).toEqual({
    id: expect.any(String),
    hairstyleId: braids,
    name: 'Salon braids',
    description: 'Described',
    type: 'braided',
    isOfficial: true,
    images: [],
    ...terms(6000),
    hairdressers: [],
  });
  expect((await api('GET', 'services/manage', undefined, member)).json()).toEqual([service]);
  expect((await t.get(`salons/${salon.id}/services`)).json()).toHaveLength(1);
  expect((await api('POST', 'services', official())).json().code).toBe('service.already_offered');
  const url = `services/${service.id}`;
  expect((await api('PUT', url, terms(7000, 90))).json()).toMatchObject(terms(7000, 90));
  const renamed = await api('PUT', url, { ...terms(1), hairstyle: { name: 'Mine' } });
  expect(renamed.json().code).toBe('service.official_hairstyle');
  expect((await api('GET', 'services/manage')).json()).toMatchObject([terms(7000, 90)]);
  expect((await api('DELETE', url)).statusCode).toBe(204);
  expect((await api('DELETE', url)).statusCode).toBe(404);
});

test('a hairstyle of the salon is renamed, pictured, and goes with its service', async () => {
  const { owner, api, add } = await scene();
  const service = await add(own('House twist'));
  expect((await api('POST', 'services', own('HOUSE TWIST'))).json().code).toBe(
    'service.already_offered',
  );
  const renamed = await api('PUT', `services/${service.id}`, own('Big twist'));
  expect(renamed.json()).toMatchObject({ name: 'Big twist', isOfficial: false });
  const upload = await t.call('POST', 'files/uploads', owner, {
    mimeType: 'image/webp',
    sizeBytes: 5,
  });
  const { fileId, uploadUrl } = upload.json();
  await fetch(uploadUrl, {
    method: 'PUT',
    body: 'hello',
    headers: { 'content-type': 'image/webp' },
  });
  const pictured = await api('PUT', `services/${service.id}/images`, { fileIds: [fileId] });
  expect(pictured.json().images).toMatchObject([{ id: fileId }]);
  await api('DELETE', `services/${service.id}`);
  expect(await t.sql`SELECT 1 FROM hairstyles WHERE id = ${service.hairstyleId}`).toEqual([]);
});

test('the owner says who does a service; those who stay keep their price', async () => {
  const { salon, awa, hire, api, add } = await scene();
  const [binta, waiting] = [await hire('Binta'), await hire('Waiting', 'pending')];
  const { id } = await add(official());
  const url = `services/${id}/hairdressers`;
  const first = await api('PUT', url, { hairdresserIds: [awa, waiting] });
  expect(staffOf(first.json())).toEqual({ [awa]: 6000, [waiting]: 6000 });
  // Clients only see who they can book.
  const shown = (await t.get(`salons/${salon.id}/services`)).json();
  expect(staffOf(shown[0])).toEqual({ [awa]: 6000 });

  const priced = await api('PUT', `${url}/${awa}`, terms(8000, 100));
  expect(staffOf(priced.json())).toEqual({ [awa]: 8000, [waiting]: 6000 });
  const second = await api('PUT', url, { hairdresserIds: [awa, binta] });
  expect(staffOf(second.json())).toEqual({ [awa]: 8000, [binta]: 6000 });
  expect((await api('PUT', `${url}/${waiting}`, terms(1))).statusCode).toBe(404);

  // Binta follows the salon, Awa has her own terms.
  const raised = await api('PUT', `services/${id}`, terms(6500, 130));
  expect(raised.json().hairdressers).toMatchObject([
    { id: awa, ...terms(8000, 100) },
    { id: binta, ...terms(6500, 130) },
  ]);
  expect((await api('PUT', url, { hairdresserIds: [] })).json().hairdressers).toEqual([]);
});

test('the services of one hairdresser are set as a list', async () => {
  const { awa, hire, api, add } = await scene();
  const binta = await hire('Binta');
  const [one, two, three] = [await add(official()), await add(own('Two')), await add(own('Zed'))];
  await api('PUT', `services/${one.id}/hairdressers`, { hairdresserIds: [awa, binta] });
  const url = `hairdressers/${awa}/services`;
  await api('PUT', url, { serviceIds: [one.id, two.id] });
  const res = await api('PUT', url, { serviceIds: [two.id, three.id] });
  expect(res.json().map(staffOf)).toEqual([{ [binta]: 6000 }, { [awa]: 3000 }, { [awa]: 3000 }]);
});

test('people and services of another salon are refused, and nothing changes', async () => {
  const [mine, other] = [await scene(), await scene()];
  const { id } = await mine.add(official());
  const foreign = await other.add(official());
  await mine.api('PUT', `services/${id}/hairdressers`, { hairdresserIds: [mine.awa] });
  const refused = await Promise.all([
    mine.api('PUT', `services/${id}/hairdressers`, { hairdresserIds: [other.awa] }),
    mine.api('PUT', `services/${foreign.id}/hairdressers`, { hairdresserIds: [mine.awa] }),
    mine.api('PUT', `services/${foreign.id}/hairdressers/${other.awa}`, terms(1)),
    mine.api('PUT', `hairdressers/${mine.awa}/services`, { serviceIds: [foreign.id] }),
    mine.api('PUT', `hairdressers/${other.awa}/services`, { serviceIds: [id] }),
    mine.api('PUT', `services/${foreign.id}`, terms(1)),
    mine.api('PUT', `services/${foreign.id}/images`, { fileIds: [] }),
    mine.api('DELETE', `services/${foreign.id}`),
  ]);
  expect(refused.map((res) => res.statusCode)).toEqual(Array(8).fill(404));
  const [kept] = (await mine.api('GET', 'services/manage')).json();
  expect(staffOf(kept)).toEqual({ [mine.awa]: 6000 });
});

test('only the owner changes services, with valid values', async () => {
  const [{ api, member, awa, add }, other] = [await scene(), await scene()];
  const { id } = await add(official());
  for (const as of [member, other.owner]) {
    const sent = await Promise.all([
      api('POST', 'services', own('Theirs'), as),
      api('PUT', `services/${id}`, terms(1), as),
      api('PUT', `services/${id}/images`, { fileIds: [] }, as),
      api('PUT', `services/${id}/hairdressers`, { hairdresserIds: [] }, as),
      api('PUT', `services/${id}/hairdressers/${awa}`, terms(1), as),
      api('PUT', `hairdressers/${awa}/services`, { serviceIds: [] }, as),
      api('DELETE', `services/${id}`, undefined, as),
    ]);
    expect(sent.map((res) => res.statusCode)).toEqual(Array(7).fill(403));
  }
  expect((await api('GET', 'services/manage', undefined, other.member)).statusCode).toBe(403);
  const dollars = { ...own('Dollar'), price: { amount: 1, currency: 'CAD' } };
  expect((await api('POST', 'services', dollars)).json().code).toBe(
    'registration.currency_mismatch',
  );
  expect((await api('POST', 'services', { ...official(), ...own('Both') })).statusCode).toBe(422);
  expect((await api('PUT', `services/${id}`, terms(-1))).statusCode).toBe(422);
});

test('the plan limits how many services there are, even when added at once', async () => {
  const { salon, api } = await scene();
  const plan = uuidv7();
  const { ownerId } = salon;
  await t.sql`INSERT INTO plans (id, code, price, currency) VALUES (${plan}, ${plan}, 900, 'EUR')`;
  await t.sql`INSERT INTO plan_limits (plan_id, resource, max_amount) VALUES (${plan}, 'services', 1)`;
  await t.sql`INSERT INTO billing_customers (user_id, stripe_customer_id) VALUES (${ownerId}, ${ownerId})`;
  await t.sql`INSERT INTO subscriptions (id, user_id, plan_id, stripe_subscription_id, status,
      current_period_start, current_period_end)
    VALUES (${uuidv7()}, ${ownerId}, ${plan}, ${plan}, 'active', '2020-01-01', '2040-01-01')`;
  const sent = await Promise.all([
    api('POST', 'services', official()),
    api('POST', 'services', own('Second')),
  ]);
  expect(sent.map((res) => res.statusCode).toSorted()).toEqual([201, 403]);
});
