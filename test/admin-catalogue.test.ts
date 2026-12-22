import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
type As = NonNullable<Parameters<typeof t.call>[2]>;
let admin: As;
let root: As;
let client: As;
beforeAll(async () => {
  t = await startTestApp();
  admin = { userId: await t.fixtures.user('admin', 'Ada', 'Min'), role: 'admin' };
  root = { userId: await t.fixtures.user('super_admin'), role: 'super_admin' };
  client = { userId: await t.fixtures.user('client'), role: 'client' };
});
afterAll(() => t.stop());

const api = (method: Parameters<typeof t.call>[0], path: string, body?: object, as = admin) =>
  t.call(method, `admin/${path}`, as, body);

async function upload(as: As): Promise<string> {
  const type = 'image/webp';
  const started = await t.call('POST', 'files/uploads', as, { mimeType: type, sizeBytes: 5 });
  const { fileId, uploadUrl } = started.json();
  await fetch(uploadUrl, { method: 'PUT', body: 'hello', headers: { 'content-type': type } });
  return fileId;
}

test('a hairstyle enters the catalogue, changes and leaves it', async () => {
  const [one, two] = [await upload(admin), await upload(root)];
  const name = `Twists ${uuidv7()}`;
  const body = { name, type: 'braided', imageFileIds: [one] };
  const res = await api('POST', 'hairstyles', body);
  expect(res.statusCode).toBe(201);
  const { id, ...created } = res.json();
  expect(created).toEqual({
    name,
    description: '',
    type: 'braided',
    images: [{ id: one, url: expect.any(String) }],
    isOfficial: true,
    createdBy: { id: admin.userId, firstName: 'Ada', lastName: 'Min' },
    services: 0,
    reservations: 0,
  });
  expect((await t.get(`hairstyles?search=${name}`)).json().total).toBe(1);
  const again = await api('POST', 'hairstyles', { ...body, name: name.toUpperCase() });
  expect(again.json().code).toBe('hairstyle.exists');

  const change = { name: `${name} long`, imageFileIds: [two] };
  const changed = (await api('PUT', `hairstyles/${id}`, change, root)).json();
  expect(changed).toMatchObject({ name: `${name} long`, type: 'braided', images: [{ id: two }] });
  expect((await api('GET', `hairstyles/${id}`)).json()).toEqual(changed);
  expect((await api('PUT', `hairstyles/${id}`, { name: `${name} long` })).statusCode).toBe(200);
  expect((await api('DELETE', `hairstyles/${id}`)).statusCode).toBe(204);
  for (const method of ['GET', 'DELETE'] as const) {
    expect((await api(method, `hairstyles/${id}`)).statusCode).toBe(404);
  }
  const log = (await api('GET', `audit?entityId=${id}`)).json();
  expect(log.total).toBe(4);
});

test('a hairstyle in use stays, and those of professionals are only seen', async () => {
  const used = await t.fixtures.hairstyle(`Used ${uuidv7()}`);
  await t.fixtures.service((await t.fixtures.hairdresser()).id, used);
  expect((await api('GET', `hairstyles/${used}`)).json()).toMatchObject({ services: 1 });
  expect((await api('DELETE', `hairstyles/${used}`)).json().code).toBe('hairstyle.in_use');
  const name = `Custom ${uuidv7()}`;
  const custom = await t.fixtures.hairstyle(name, false);
  const search = async (official: boolean) =>
    (await api('GET', `hairstyles?search=${name}&official=${official}`)).json().total;
  expect([await search(true), await search(false)]).toEqual([0, 1]);
  expect((await api('PUT', `hairstyles/${custom}`, { name: 'Mine' })).statusCode).toBe(404);
  expect((await api('DELETE', `hairstyles/${custom}`)).statusCode).toBe(404);
  expect((await api('POST', 'hairstyles', { name: 'x', type: 'nope' })).statusCode).toBe(422);
});

// A century no other test file books in.
async function scene() {
  const [paris, douala] = [
    await t.fixtures.hairdresser({ firstName: 'Awa' }),
    await t.fixtures.hairdresser({ firstName: 'Zoe', country: 'CM' }),
  ];
  const hairstyleId = await t.fixtures.hairstyle(`Counted ${uuidv7()}`);
  const add = (pro: typeof paris, startsAt: string, status = 'completed') =>
    t.fixtures.booking({
      clientId: client.userId,
      hairdresserId: pro.id,
      hairstyleId,
      placeId: pro.placeId,
      startsAt,
      status,
    });
  // Already the first of February in Paris.
  const first = await add(paris, '1990-01-31T23:30:00Z');
  await add(paris, '1990-02-10T10:00:00Z');
  await add(douala, '1990-03-10T10:00:00Z');
  await add(douala, '1990-03-11T10:00:00Z', 'cancelled');
  return { paris, douala, hairstyleId, first };
}

test('all bookings and the figures of the platform', async () => {
  const { paris, douala, hairstyleId, first } = await scene();
  const range = 'from=1990-01-01T00:00:00Z&to=1991-01-01T00:00:00Z';
  expect((await api('GET', `reservations?${range}`)).json().total).toBe(4);
  const filtered = `reservations?${range}&hairdresserId=${douala.id}&status=cancelled`;
  expect((await api('GET', filtered)).json()).toMatchObject({
    total: 1,
    items: [{ status: 'cancelled', hairdresser: { id: douala.id } }],
  });
  expect((await api('GET', `reservations/${first}`)).json()).toMatchObject({ id: first });
  expect((await api('GET', `reservations/${uuidv7()}`)).statusCode).toBe(404);

  const EUR = { amount: 9000, currency: 'EUR' };
  const XAF = { amount: 4500, currency: 'XAF' };
  const stats = (await api('GET', 'stats?from=1990-01-01&to=1990-12-31')).json();
  expect(stats).toMatchObject({
    reservations: { total: 4, byStatus: { completed: 3, cancelled: 1, pending: 0 } },
    served: 3,
    revenue: [EUR, XAF],
    periods: [
      { period: '1990-02', served: 2, revenue: [EUR] },
      { period: '1990-03', served: 1, revenue: [XAF] },
    ],
    topHairdressers: [
      { id: paris.id, firstName: 'Awa', avatarUrl: null, served: 2, revenue: [EUR] },
      { id: douala.id, served: 1, revenue: [XAF] },
    ],
    topHairstyles: [{ id: hairstyleId, isOfficial: true, served: 3 }],
  });
  const days = (await api('GET', 'stats?from=1990-02-01&to=1990-02-10&groupBy=day')).json();
  const dates = days.periods.map((one: { period: string }) => one.period);
  expect(dates).toEqual(['1990-02-01', '1990-02-10']);
  const empty = (await api('GET', 'stats?from=1980-01-01&to=1980-01-01')).json();
  expect(empty).toMatchObject({ served: 0, revenue: [], periods: [], topHairdressers: [] });
});

test('only administrators, and only ranges that make sense', async () => {
  const stats = 'stats?from=1990-01-01&to=1990-12-31';
  for (const path of ['hairstyles', 'reservations', `reservations/${uuidv7()}`, stats]) {
    expect((await api('GET', path, undefined, client)).statusCode).toBe(403);
    expect((await t.get(`admin/${path}`)).statusCode).toBe(401);
  }
  expect((await api('POST', 'hairstyles', { name: 'x' }, client)).statusCode).toBe(403);
  for (const query of [
    '',
    '?from=1990-02-01&to=1990-01-01',
    '?from=1990-01-01&to=1992-01-01&groupBy=day',
  ]) {
    expect((await api('GET', `stats${query}`)).statusCode).toBe(422);
  }
});
