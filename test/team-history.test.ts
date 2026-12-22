import 'reflect-metadata';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
beforeAll(async () => {
  t = await startTestApp();
});
afterAll(() => t.stop());

async function scene() {
  const salon = await t.fixtures.salon();
  const owner = { userId: salon.ownerId, role: 'salon_owner' } as const;
  const [awa, zoe] = [
    await t.fixtures.hairdresser({ firstName: 'Awa', lastName: 'Ba' }),
    await t.fixtures.hairdresser({ firstName: 'Zoe', lastName: 'Li' }),
  ];
  await t.fixtures.member(salon.id, awa.id);
  await t.fixtures.member(salon.id, zoe.id);
  const url = `salons/${salon.id}`;
  const changed = await t.call('PUT', `${url}/hairdressers/${awa.id}/role`, owner, {
    role: 'senior_stylist',
    reason: 'Runs the evenings',
  });
  expect(changed.statusCode).toBe(200);
  await t.call('POST', `${url}/hairdressers/${awa.id}/suspend`, owner, {});
  await t.call('POST', `${url}/leave`, { userId: zoe.id, role: 'hairdresser' }, {});
  return { salon, owner, awa, zoe, url };
}

test('the owner sees who did what in the team, newest first', async () => {
  const { salon, owner, awa, zoe, url } = await scene();
  const res = await t.call('GET', `${url}/audit`, owner);
  expect(res.statusCode).toBe(200);
  const { items, total } = res.json();
  expect(total).toBe(3);
  expect(items).toMatchObject([
    { action: 'left', hairdresser: { id: zoe.id, firstName: 'Zoe' }, actor: { id: zoe.id } },
    { action: 'suspended', hairdresser: { id: awa.id }, actor: { id: salon.ownerId } },
    {
      action: 'role_changed',
      hairdresser: { id: awa.id, firstName: 'Awa', lastName: 'Ba', avatarUrl: null },
      actor: { firstName: 'Owner', lastName: 'One' },
      newRole: 'senior_stylist',
      reason: 'Runs the evenings',
      cancelledReservations: 0,
    },
  ]);
  expect(items[2].oldRole).toEqual(expect.any(String));
  expect(items[0]).toMatchObject({ oldRole: null, newRole: null, reason: '' });
});

test('the history is filtered and paged', async () => {
  const { owner, awa, url } = await scene();
  const actions = async (query: string) =>
    (await t.call('GET', `${url}/audit?${query}`, owner))
      .json()
      .items.map((item: { action: string }) => item.action);
  expect(await actions('action=role_changed')).toEqual(['role_changed']);
  expect(await actions(`hairdresserId=${awa.id}`)).toEqual(['suspended', 'role_changed']);
  expect(await actions('offset=1&limit=1')).toEqual(['suspended']);
  expect((await t.call('GET', `${url}/audit?action=danced`, owner)).statusCode).toBe(422);
});

test('for the owner of this salon only', async () => {
  const { awa, url } = await scene();
  const other = await t.fixtures.salon();
  const member = { userId: awa.id, role: 'hairdresser' } as const;
  expect((await t.call('GET', `${url}/audit`, member)).statusCode).toBe(403);
  const stranger = { userId: other.ownerId, role: 'salon_owner' } as const;
  expect((await t.call('GET', `${url}/audit`, stranger)).statusCode).toBe(403);
  expect((await t.call('GET', `salons/${other.id}/audit`, stranger)).json()).toMatchObject({
    items: [],
    total: 0,
  });
});
