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
async function newSalon(name = 'Chez Invite') {
  const salon = await t.fixtures.salon({ name });
  const owner: As = { userId: salon.ownerId, role: 'salon_owner' };
  const url = `salons/${salon.id}/invitations`;
  const invite = (hairdresserId: string, as = owner) => t.call('POST', url, as, { hairdresserId });
  return { salon, owner, url, invite };
}
async function newPro() {
  const { id } = await t.fixtures.hairdresser({ firstName: 'Fanta', lastName: 'Diop' });
  const as: As = { userId: id, role: 'hairdresser' };
  const answer = (salonId: string, how: string) =>
    t.call('POST', `me/salon-invitations/${salonId}/${how}`, as, {});
  const received = async () => (await t.call('GET', 'me/salon-invitations', as)).json();
  return { id, as, answer, received };
}
const noticesOf = async (userId: string) =>
  (
    await t.sql`SELECT data->'notice' AS notice FROM pgboss.job WHERE name = 'account.notice'
      AND data->>'userId' = ${userId} AND data->>'channel' = 'email' ORDER BY created_on`
  ).map((row) => row.notice);
const expire = (hairdresserId: string) =>
  t.sql`UPDATE salon_invitations SET expires_at = now() - interval '1 minute'
    WHERE hairdresser_id = ${hairdresserId}`;

test('an accepted invitation makes a member the owner still approves', async () => {
  const [{ salon, owner, url, invite }, other, pro] = [
    await newSalon(),
    await newSalon('Other'),
    await newPro(),
  ];
  const sent = await invite(pro.id);
  expect(sent.statusCode).toBe(201);
  expect(sent.json()).toEqual({
    hairdresser: { id: pro.id, firstName: 'Fanta', lastName: 'Diop', avatarUrl: null },
    expiresAt: expect.any(String),
  });
  const days = (Date.parse(sent.json().expiresAt) - Date.now()) / 86_400_000;
  expect(days).toBeCloseTo(7, 1);
  expect((await invite(pro.id)).json().code).toBe('salon.already_invited');
  expect((await other.invite(pro.id)).statusCode).toBe(201);
  expect((await t.call('GET', url, owner)).json()).toEqual({
    items: [sent.json()],
    total: 1,
    hasNext: false,
  });
  const mine = await pro.received();
  expect(mine.total).toBe(2);
  expect(mine.items[1]).toMatchObject({
    salon: { id: salon.id, name: 'Chez Invite', logoUrl: null, place: { id: salon.placeId } },
  });

  expect((await pro.answer(salon.id, 'accept')).statusCode).toBe(204);
  expect((await pro.received()).total).toBe(0);
  expect((await t.call('GET', url, owner)).json().total).toBe(0);
  const team = (await t.call('GET', `salons/${salon.id}/hairdressers`, owner)).json();
  expect(team.items).toMatchObject([
    { hairdresserId: pro.id, status: 'pending', role: 'junior_stylist' },
  ]);
  expect((await invite(pro.id)).json().code).toBe('salon.already_in_a_team');
  expect(await noticesOf(pro.id)).toEqual([
    { kind: 'salon_invited', name: 'Chez Invite' },
    { kind: 'salon_invited', name: 'Other' },
  ]);
  expect(await noticesOf(owner.userId)).toEqual([
    { kind: 'salon_invitation_accepted', name: 'Fanta Diop' },
  ]);
});

test('declined, withdrawn and expired invitations are gone, and can be sent again', async () => {
  const [{ salon, owner, url, invite }, pro] = [await newSalon(), await newPro()];
  await invite(pro.id);
  expect((await pro.answer(salon.id, 'decline')).statusCode).toBe(204);
  expect((await noticesOf(owner.userId))[0].kind).toBe('salon_invitation_declined');
  expect((await pro.answer(salon.id, 'accept')).statusCode).toBe(404);

  expect((await invite(pro.id)).statusCode).toBe(201);
  expect((await t.call('DELETE', `${url}/${pro.id}`, owner)).statusCode).toBe(204);
  expect((await t.call('DELETE', `${url}/${pro.id}`, owner)).statusCode).toBe(404);

  await invite(pro.id);
  await expire(pro.id);
  expect((await pro.received()).total).toBe(0);
  expect((await t.call('GET', url, owner)).json().total).toBe(0);
  expect((await pro.answer(salon.id, 'accept')).statusCode).toBe(404);
  expect((await invite(pro.id)).statusCode).toBe(201);
});

test('two salons accepted at once make one membership', async () => {
  const [one, two, pro] = [await newSalon(), await newSalon(), await newPro()];
  await one.invite(pro.id);
  await two.invite(pro.id);
  const answers = await Promise.all([one, two].map(({ salon }) => pro.answer(salon.id, 'accept')));
  expect(answers.map((res) => res.statusCode).toSorted()).toEqual([204, 404]);
  const rows = await t.sql`SELECT 1 FROM salon_members WHERE hairdresser_id = ${pro.id}`;
  expect(rows).toHaveLength(1);
});

test('only the owner of an open salon invites, and only hairdressers', async () => {
  const [{ salon, url, invite }, other, pro] = [await newSalon(), await newSalon(), await newPro()];
  expect((await invite(pro.id, other.owner)).statusCode).toBe(403);
  expect((await invite(pro.id, pro.as)).statusCode).toBe(403);
  expect((await t.call('GET', url, other.owner)).statusCode).toBe(403);
  expect((await t.call('GET', url)).statusCode).toBe(401);
  expect((await t.call('DELETE', `${url}/${pro.id}`, other.owner)).statusCode).toBe(403);
  expect((await invite('nope')).statusCode).toBe(422);
  expect((await invite(uuidv7())).statusCode).toBe(404);
  expect((await invite(await t.fixtures.user('client'))).statusCode).toBe(404);
  expect((await t.call('GET', 'me/salon-invitations', other.owner)).statusCode).toBe(403);

  await invite(pro.id);
  await t.sql`UPDATE salons SET status = 'suspended' WHERE id = ${salon.id}`;
  expect((await pro.received()).total).toBe(0);
  expect((await pro.answer(salon.id, 'accept')).statusCode).toBe(404);
  expect((await invite((await newPro()).id)).statusCode).toBe(403);
});
