import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { Mailer, type MailMessage } from '../src/mail/mailer.js';
import { STAFF_ROLES } from '../src/professionals/staff-roles.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
let twists: string;
beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Team braids');
  twists = await t.fixtures.hairstyle('Team twists');
});
afterAll(() => t.stop());

type As = NonNullable<Parameters<typeof t.call>[2]>;
async function person(salonId: string, firstName: string, status = 'active') {
  const { id } = await t.fixtures.hairdresser({ firstName, lastName: 'Team' });
  await t.fixtures.member(salonId, id, status);
  return { id, as: { userId: id, role: 'hairdresser' } as As };
}
async function scene(status = 'active') {
  const salon = await t.fixtures.salon({ name: 'Chez Team' });
  const owner: As = { userId: salon.ownerId, role: 'salon_owner' };
  const member = await person(salon.id, 'Binta', status);
  const team = `salons/${salon.id}/hairdressers`;
  const act = (action: string, as = owner) =>
    t.call('POST', `${team}/${member.id}/${action}`, as, {});
  return { salon, owner, member, team, act };
}
async function limitTo(ownerId: string, amount: number) {
  const plan = uuidv7();
  await t.sql`INSERT INTO plans (id, code, price, currency) VALUES (${plan}, ${plan}, 900, 'EUR')`;
  await t.sql`INSERT INTO plan_limits (plan_id, resource, max_amount)
    VALUES (${plan}, 'team_members', ${amount})`;
  await t.sql`INSERT INTO billing_customers (user_id, stripe_customer_id) VALUES (${ownerId}, ${ownerId})`;
  await t.sql`INSERT INTO subscriptions (id, user_id, plan_id, stripe_subscription_id, status,
      current_period_start, current_period_end)
    VALUES (${uuidv7()}, ${ownerId}, ${plan}, ${plan}, 'active', '2020-01-01', '2040-01-01')`;
}
const noticesOf = async (userId: string) =>
  (
    await t.sql`SELECT data->'notice' AS notice FROM pgboss.job WHERE name = 'account.notice'
      AND data->>'userId' = ${userId} AND data->>'channel' = 'push' ORDER BY created_on`
  ).map((row) => row.notice);
const auditOf = (salonId: string) =>
  t.sql`SELECT action, actor_id, details FROM audit_log WHERE entity_type = 'salon'
    AND entity_id = ${salonId} ORDER BY id`;

test('the roles in the code are those of the database', async () => {
  const rows = await t.sql`SELECT name FROM staff_roles ORDER BY id`;
  expect(rows.map((row) => row.name)).toEqual([...STAFF_ROLES]);
});

test('the owner sees everything, a colleague no contact details nor figures', async () => {
  const { salon, owner, member, team } = await scene();
  const colleague = await person(salon.id, 'Awa');
  await t.fixtures.salonService(salon.id, braids, [member.id]);
  const clientId = await t.fixtures.user('client');
  const booking = {
    clientId,
    hairdresserId: member.id,
    hairstyleId: braids,
    placeId: salon.placeId,
  };
  await t.fixtures.booking({ ...booking, salonId: salon.id, rating: 4 });
  await t.fixtures.booking({ ...booking, salonId: salon.id, status: 'no_show' });
  await t.fixtures.booking({
    ...booking,
    salonId: salon.id,
    status: 'accepted',
    startsAt: '2030-01-07T09:00:00Z',
  });
  // On their own account: not the business of the salon.
  await t.fixtures.booking(booking);

  const seen = await t.call('GET', team, owner);
  expect(seen.statusCode).toBe(200);
  expect(seen.json()).toMatchObject({ total: 2, hasNext: false });
  expect(seen.json().items[1]).toEqual({
    hairdresserId: member.id,
    firstName: 'Binta',
    lastName: 'Team',
    avatarUrl: null,
    role: 'stylist',
    status: 'active',
    joinedAt: expect.any(String),
    rating: { average: 4, count: 1 },
    specialties: ['Team braids'],
    contact: { email: `${member.id}@example.com`, phone: '+33600000000' },
    reservations: { completed: 1, noShow: 1, upcoming: 1 },
  });
  const [self, other] = (await t.call('GET', team, colleague.as)).json().items;
  expect(self.contact).not.toBeNull();
  expect(other).toMatchObject({ firstName: 'Binta', contact: null, reservations: null });
  const one = await t.call('GET', `${team}/${member.id}`, colleague.as);
  expect(one.json()).toEqual(other);
});

test('the list is filtered and paged', async () => {
  const { salon, owner, team } = await scene();
  await person(salon.id, 'Zoe', 'pending');
  const names = async (query: string) =>
    (await t.call('GET', `${team}?${query}`, owner))
      .json()
      .items.map((item: { firstName: string }) => item.firstName);
  expect(await names('status=pending')).toEqual(['Zoe']);
  expect(await names('search=zoe%20t')).toEqual(['Zoe']);
  expect(await names('role=stylist&offset=1')).toEqual(['Zoe']);
  expect(await names('role=apprentice')).toEqual([]);
  expect((await t.call('GET', `${team}?role=manager`, owner)).statusCode).toBe(422);
});

test('outsiders see no team, and someone waiting only themself', async () => {
  const { member, team } = await scene('pending');
  const other = await scene();
  expect((await t.call('GET', team)).statusCode).toBe(401);
  expect((await t.call('GET', team, other.owner)).statusCode).toBe(403);
  expect((await t.call('GET', team, other.member.as)).statusCode).toBe(403);
  expect((await t.call('GET', team, member.as)).statusCode).toBe(403);
  const own = await t.call('GET', `${team}/${member.id}`, member.as);
  expect(own.json()).toMatchObject({ status: 'pending', contact: { phone: '+33600000000' } });
  const missing = await t.call('GET', `${other.team}/${member.id}`, other.owner);
  expect(missing.statusCode).toBe(404);
  const unknown = await t.call('GET', `salons/${uuidv7()}/hairdressers`, other.owner);
  expect(unknown.statusCode).toBe(404);
});

test('an approved member offers what the salon does', async () => {
  const { salon, owner, member, act } = await scene('pending');
  await t.fixtures.salonService(salon.id, braids, [], 6000);
  await t.fixtures.salonService(salon.id, twists, [], 7000);
  const res = await act('approve');
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({
    status: 'active',
    specialties: ['Team braids', 'Team twists'],
  });
  const services = (await t.get(`salons/${salon.id}/services`)).json();
  const list = services.items ?? services;
  expect(list[0].hairdressers).toMatchObject([
    { id: member.id, price: { amount: 6000, currency: 'EUR' } },
  ]);
  expect((await act('approve')).json().code).toBe('salon.member_status_conflict');
  expect(await noticesOf(member.id)).toEqual([
    { kind: 'salon_member_approved', name: 'Chez Team' },
  ]);
  expect(await auditOf(salon.id)).toEqual([
    {
      action: 'salon.member_approved',
      actor_id: owner.userId,
      details: { hairdresserId: member.id },
    },
  ]);
});

test('suspending keeps the bookings, and reactivating brings the member back', async () => {
  const { member, act } = await scene();
  expect((await act('reactivate')).json().code).toBe('salon.member_status_conflict');
  expect((await act('suspend')).json()).toMatchObject({ status: 'suspended' });
  expect((await act('suspend')).statusCode).toBe(409);
  expect((await act('reactivate')).json()).toMatchObject({ status: 'active' });
  expect((await noticesOf(member.id)).map((notice) => notice.kind)).toEqual([
    'salon_member_suspended',
    'salon_member_reactivated',
  ]);
});

test('the plan limits the active team, even when approving at once', async () => {
  const { salon, owner, member, team } = await scene('pending');
  const second = await person(salon.id, 'Second', 'pending');
  await limitTo(salon.ownerId, 1);
  const sent = await Promise.all(
    [member, second].map(({ id }) => t.call('POST', `${team}/${id}/approve`, owner, {})),
  );
  expect(sent.map((res) => res.statusCode).toSorted()).toEqual([200, 403]);
  expect(sent.find((res) => res.statusCode === 403)?.json().code).toBe('plan.limit_reached');
});

test('a role changes with a reason, which is kept', async () => {
  const { salon, owner, member, team } = await scene();
  const url = `${team}/${member.id}/role`;
  const res = await t.call('PUT', url, owner, { role: 'senior_stylist', reason: 'Five years' });
  expect(res.json()).toMatchObject({ role: 'senior_stylist' });
  expect((await t.call('PUT', url, owner, { role: 'senior_stylist' })).statusCode).toBe(422);
  const manager = await t.call('PUT', url, owner, { role: 'manager', reason: 'x' });
  expect(manager.statusCode).toBe(422);
  const audit = await auditOf(salon.id);
  expect(audit.map((row) => row.details)).toEqual([
    { hairdresserId: member.id, from: 'stylist', to: 'senior_stylist', reason: 'Five years' },
  ]);
});

test('only the owner manages the team', async () => {
  const { salon, member, team, act } = await scene();
  const other = await scene();
  const role = { role: 'stylist', reason: 'x' };
  for (const as of [member.as, other.owner]) {
    for (const action of ['approve', 'suspend', 'reactivate']) {
      expect((await act(action, as)).statusCode).toBe(403);
    }
    expect((await t.call('PUT', `${team}/${member.id}/role`, as, role)).statusCode).toBe(403);
    expect((await t.call('DELETE', `${team}/${member.id}`, as)).statusCode).toBe(403);
  }
  expect((await t.call('DELETE', `${team}/${other.member.id}`, other.owner)).statusCode).toBe(403);
  expect((await t.call('POST', `salons/${salon.id}/leave`, other.member.as)).statusCode).toBe(404);
});

test('an employee needs no phone', async () => {
  const { salon, owner } = await scene();
  const person = { firstName: 'Awa', lastName: 'Diop', email: `${uuidv7()}@example.com` };
  const res = await t.call('POST', `salons/${salon.id}/employees`, owner, person);
  expect(res.statusCode).toBe(201);
  expect(res.json().contact).toEqual({ email: person.email, phone: null });
});

test('the salon opens an account, and the employee chooses the password', async () => {
  const { salon, owner, member } = await scene();
  await t.fixtures.salonService(salon.id, braids);
  const url = `salons/${salon.id}/employees`;
  const email = `${uuidv7()}@example.com`;
  const person = { firstName: 'Coumba', lastName: 'Fall', email, phone: '+33612345678' };
  const res = await t.call('POST', url, owner, person);
  expect(res.statusCode).toBe(201);
  expect(res.json()).toMatchObject({
    firstName: 'Coumba',
    role: 'junior_stylist',
    status: 'active',
    specialties: ['Team braids'],
    contact: { email, phone: '+33612345678' },
  });
  const id = res.json().hairdresserId;
  expect(await noticesOf(id)).toEqual([{ kind: 'salon_account_created', name: 'Chez Team' }]);
  expect((await auditOf(salon.id)).at(-1)?.action).toBe('salon.member_created');

  const login = (password: string) => t.call('POST', 'auth/login', undefined, { email, password });
  expect((await login('')).statusCode).toBe(422);
  expect((await login('anything at all')).statusCode).toBe(401);
  const mails: MailMessage[] = [];
  const mailer = vi.spyOn(t.app.get(Mailer), 'send').mockImplementation(async (mail) => {
    mails.push(mail);
  });
  await t.call('POST', 'auth/password-reset/request', undefined, { email });
  mailer.mockRestore();
  const code = /\b\d{6}\b/.exec(mails[0]?.text ?? '')?.[0];
  const newPassword = 'my own password';
  const confirm = await t.call('POST', 'auth/password-reset/confirm', undefined, {
    email,
    code,
    newPassword,
  });
  expect(confirm.statusCode).toBeLessThan(300);
  const session = await login(newPassword);
  expect(session.json().user).toMatchObject({ id, role: 'hairdresser', emailVerified: true });

  expect((await t.call('POST', url, owner, person)).json().code).toBe('auth.email_taken');
  const other = { ...person, email: `${uuidv7()}@example.com` };
  expect((await t.call('POST', url, member.as, other)).statusCode).toBe(403);
  expect((await t.call('POST', url, (await scene()).owner, other)).statusCode).toBe(403);
  expect((await t.call('POST', url, owner, { ...other, phone: '06' })).statusCode).toBe(422);
  await limitTo(salon.ownerId, 2);
  expect((await t.call('POST', url, owner, other)).json().code).toBe('plan.limit_reached');
  expect(await t.sql`SELECT 1 FROM users WHERE email = ${other.email}`).toEqual([]);
});

test('a removed member loses the bookings of the salon, not their own', async () => {
  const { salon, owner, member, team } = await scene();
  const service = await t.fixtures.salonService(salon.id, braids, [member.id]);
  const clientId = await t.fixtures.user('client');
  const at = (startsAt: string, status: string, salonId?: string) =>
    t.fixtures.booking({
      clientId,
      hairdresserId: member.id,
      hairstyleId: braids,
      placeId: salon.placeId,
      startsAt,
      status,
      ...(salonId && { salonId }),
    });
  const pending = await at('2030-01-07T08:00:00Z', 'pending', salon.id);
  const moving = await at('2030-01-07T10:00:00Z', 'rescheduling', salon.id);
  await t.sql`INSERT INTO reschedule_proposals (reservation_id, proposed_starts_at, reason)
    VALUES (${moving}, '2030-01-09T10:00:00Z', '')`;
  const own = await at('2030-01-08T10:00:00Z', 'accepted');
  const past = await at('2026-01-05T10:00:00Z', 'accepted', salon.id);

  const res = await t.call('DELETE', `${team}/${member.id}`, owner);
  expect([res.statusCode, res.json()]).toEqual([200, { cancelledReservations: 2 }]);
  const rows = await t.sql`SELECT id, status FROM reservations WHERE hairdresser_id = ${member.id}`;
  expect(Object.fromEntries(rows.map((row) => [row.id, row.status]))).toEqual({
    [pending]: 'cancelled',
    [moving]: 'cancelled',
    [own]: 'accepted',
    [past]: 'accepted',
  });
  const why = await t.sql`SELECT cancelled_by FROM reservation_cancellations
    WHERE reservation_id IN (${pending}, ${moving})`;
  expect(why.map((row) => row.cancelled_by)).toEqual([owner.userId, owner.userId]);
  const told = await t.sql`SELECT user_id, kind FROM notifications
    WHERE reservation_id IN (${pending}, ${moving})`;
  expect(told).toEqual([1, 2].map(() => ({ user_id: clientId, kind: 'appointment_cancelled' })));
  expect(
    await t.sql`SELECT 1 FROM salon_service_hairdressers WHERE service_id = ${service}`,
  ).toEqual([]);
  expect((await t.call('GET', 'me/salon', member.as)).statusCode).toBe(404);
  expect((await noticesOf(member.id)).at(-1).kind).toBe('salon_member_removed');
  expect((await t.call('DELETE', `${team}/${member.id}`, owner)).statusCode).toBe(404);
});

test('a member leaves by themself, and the owner is told', async () => {
  const { salon, owner, member } = await scene();
  const leave = (as: As) => t.call('POST', `salons/${salon.id}/leave`, as, {});
  expect((await leave(owner)).statusCode).toBe(403);
  const res = await leave(member.as);
  expect([res.statusCode, res.json()]).toEqual([200, { cancelledReservations: 0 }]);
  expect(await noticesOf(owner.userId)).toEqual([
    { kind: 'salon_member_left', name: 'Binta Team' },
  ]);
  expect((await leave(member.as)).statusCode).toBe(404);
});

test('no booking is left behind when a client books while the member is removed', async () => {
  for (const _ of [1, 2, 3, 4]) {
    const { salon, owner, member, team } = await scene();
    await t.fixtures.salonService(salon.id, braids, [member.id]);
    const client: As = { userId: await t.fixtures.user('client'), role: 'client' };
    const input = { hairstyleId: braids, hairdresserId: member.id, mode: 'pro_place' };
    const [booked, removed] = await Promise.all([
      t.call('POST', 'reservations', client, { ...input, startsAt: '2030-01-07T08:00:00Z' }),
      t.call('DELETE', `${team}/${member.id}`, owner),
    ]);
    expect(removed.statusCode).toBe(200);
    expect([201, 404, 409]).toContain(booked.statusCode);
    const open = await t.sql`SELECT 1 FROM reservations WHERE hairdresser_id = ${member.id}
      AND status <> 'cancelled'`;
    expect(open).toEqual([]);
  }
});
