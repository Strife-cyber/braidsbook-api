import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { type Env, loadEnv } from '../src/config/env.js';
import { ENV } from '../src/db/db.module.js';
import { InMemoryMailer, Mailer } from '../src/mail/mailer.js';
import { joinLink } from '../src/salon-team/join-page.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
const inbox = new InMemoryMailer();
beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Invitation braids');
});
beforeEach(() => {
  vi.spyOn(t.app.get(Mailer), 'send').mockImplementation((mail) => inbox.send(mail));
});
afterAll(() => t.stop());

type As = NonNullable<Parameters<typeof t.call>[2]>;
const newEmail = () => `${uuidv7()}@example.com`;
const codeSentTo = (email: string) => {
  const code = /\/api\/v2\/join#([A-Z0-9]{8})\s/.exec(inbox.lastTo(email)?.text ?? '')?.[1];
  if (!code) throw new Error('no code in the last mail');
  return code;
};
async function newSalon(name = 'Chez Mail') {
  const salon = await t.fixtures.salon({ name });
  const owner: As = { userId: salon.ownerId, role: 'salon_owner' };
  const url = `salons/${salon.id}/email-invitations`;
  const invite = (email: string, as = owner) => t.call('POST', url, as, { email });
  const team = async () => (await t.call('GET', `salons/${salon.id}/hairdressers`, owner)).json();
  return { salon, owner, url, invite, team };
}
const find = (code: string) => t.call('POST', 'email-invitations/find', undefined, { code });
const accept = (code: string, as?: As) => t.call('POST', 'email-invitations/accept', as, { code });
const awa = { firstName: 'Awa', lastName: 'Diop', password: 'a long password', language: 'en' };
const register = (code: string, person: object = awa) =>
  t.call('POST', 'email-invitations/register', undefined, { ...person, code });
const noticesOf = async (userId: string) =>
  (
    await t.sql`SELECT data->'notice' AS notice FROM pgboss.job WHERE name = 'account.notice'
      AND data->>'userId' = ${userId} AND data->>'channel' = 'email' ORDER BY created_on`
  ).map((row) => row.notice);

test('someone new opens the link, brings their name and password, and is in the team', async () => {
  const { salon, owner, url, invite, team } = await newSalon();
  await t.fixtures.salonService(salon.id, braids);
  const email = newEmail();
  const sent = await invite(email);
  expect(sent.statusCode).toBe(201);
  expect(sent.json()).toEqual({ id: expect.any(String), email, expiresAt: expect.any(String) });
  expect((await t.call('GET', url, owner)).json()).toMatchObject({
    items: [sent.json()],
    total: 1,
  });
  const code = codeSentTo(email);
  expect(inbox.lastTo(email)?.subject).toBe('Chez Mail vous invite dans son équipe');

  const found = await find(` ${code.slice(0, 4).toLowerCase()}-${code.slice(4)} `);
  expect(found.statusCode).toBe(200);
  expect(found.json()).toMatchObject({
    salon: { id: salon.id, name: 'Chez Mail', logoUrl: null, place: { id: salon.placeId } },
    email,
    hasAccount: false,
  });

  const joined = await register(code);
  expect(joined.statusCode).toBe(201);
  const { user, accessToken } = joined.json();
  expect(user).toMatchObject({ role: 'hairdresser', firstName: 'Awa', email, emailVerified: true });
  expect(accessToken).toEqual(expect.any(String));
  // The mail with the code already proved the address.
  expect(inbox.sent.filter((mail) => mail.to === email)).toHaveLength(1);
  expect((await team()).items).toMatchObject([
    { hairdresserId: user.id, status: 'active', specialties: ['Invitation braids'] },
  ]);
  expect(await noticesOf(owner.userId)).toEqual([
    { kind: 'salon_invitation_accepted', name: 'Awa Diop' },
  ]);
  expect((await t.call('GET', url, owner)).json().total).toBe(0);
  expect((await register(code)).json().code).toBe('salon.invitation_invalid');
  const login = { email, password: awa.password };
  expect((await t.call('POST', 'auth/login', undefined, login)).statusCode).toBe(200);
});

test('a hairdresser with an account accepts with it, even one made with another email', async () => {
  const { salon, invite, team } = await newSalon();
  const { id } = await t.fixtures.hairdresser({ firstName: 'Fanta' });
  const as: As = { userId: id, role: 'hairdresser' };
  await invite(`${id}@example.com`);
  expect((await find(codeSentTo(`${id}@example.com`))).json().hasAccount).toBe(true);
  // They still sign up once only.
  const known = await register(codeSentTo(`${id}@example.com`));
  expect(known.json().code).toBe('auth.email_taken');

  const other = newEmail();
  await invite(other);
  expect((await accept(codeSentTo(other), as)).statusCode).toBe(204);
  expect((await team()).items).toMatchObject([{ hairdresserId: id, status: 'active' }]);
  const third = newEmail();
  await invite(third);
  expect((await accept(codeSentTo(third), as)).json().code).toBe('salon.already_in_a_team');
  expect((await invite(`${id}@example.com`)).json().code).toBe('salon.already_in_a_team');
  const rows = await t.sql`SELECT 1 FROM salon_members WHERE salon_id = ${salon.id}`;
  expect(rows).toHaveLength(1);
});

test('a mail that does not leave changes nothing', async () => {
  const { owner, url, invite } = await newSalon();
  const email = newEmail();
  await invite(email);
  const code = codeSentTo(email);
  vi.spyOn(t.app.get(Mailer), 'send').mockRejectedValue(new Error('refused'));
  expect((await invite(email)).statusCode).toBe(500);
  expect((await invite(newEmail())).statusCode).toBe(500);
  expect((await find(code)).statusCode).toBe(200);
  expect((await t.call('GET', url, owner)).json().total).toBe(1);
});

test('the database waits for no mail server', async () => {
  const { salon, invite } = await newSalon();
  const email = newEmail();
  await invite(email);
  const seen: number[] = [];
  vi.spyOn(t.app.get(Mailer), 'send').mockImplementation(async () => {
    // Fails when a transaction still holds the invitation.
    const rows = await t.sql`SELECT 1 FROM email_invitations WHERE salon_id = ${salon.id}
      FOR UPDATE NOWAIT`;
    seen.push(rows.length);
  });
  expect((await invite(email)).statusCode).toBe(201);
  expect(seen).toEqual([1]);
});

test('several mails that fail together leave the link they have', async () => {
  const { invite } = await newSalon();
  const email = newEmail();
  await invite(email);
  const code = codeSentTo(email);
  // Both are on their way before the first one fails.
  let waiting = 0;
  let open = () => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  vi.spyOn(t.app.get(Mailer), 'send').mockImplementation(async () => {
    const turn = ++waiting;
    if (turn === 2) open();
    await gate;
    await new Promise((done) => setTimeout(done, turn * 50));
    throw new Error('refused');
  });
  const answers = await Promise.all([invite(email), invite(email)]);
  expect(answers.map((res) => res.statusCode)).toEqual([500, 500]);
  expect((await find(code)).statusCode).toBe(200);
});

test('a mail that fails late does not undo a newer invitation', async () => {
  const { invite } = await newSalon();
  const email = newEmail();
  const send = vi.spyOn(t.app.get(Mailer), 'send');
  send.mockImplementationOnce(async () => {
    send.mockImplementation((mail) => inbox.send(mail));
    expect((await invite(email)).statusCode).toBe(201);
    throw new Error('refused');
  });
  expect((await invite(email)).statusCode).toBe(500);
  expect((await find(codeSentTo(email))).statusCode).toBe(200);
});

test('someone with an account gets the mail in their language', async () => {
  const { invite } = await newSalon();
  const { id } = await t.fixtures.hairdresser();
  await t.sql`UPDATE user_profiles SET language = 'en' WHERE user_id = ${id}`;
  await invite(`${id}@example.com`);
  expect(inbox.lastTo(`${id}@example.com`)?.subject).toBe('Chez Mail invites you to their team');
});

test('no old invitation brings back someone the salon removed', async () => {
  const { salon, owner, invite } = await newSalon();
  const { id } = await t.fixtures.hairdresser();
  const as: As = { userId: id, role: 'hairdresser' };
  await invite(`${id}@example.com`);
  const code = codeSentTo(`${id}@example.com`);
  await t.call('POST', `salons/${salon.id}/invitations`, owner, { hairdresserId: id });
  const url = `me/salon-invitations/${salon.id}/accept`;
  expect((await t.call('POST', url, as, {})).statusCode).toBe(204);
  await t.call('DELETE', `salons/${salon.id}/hairdressers/${id}`, owner);
  expect((await accept(code, as)).json().code).toBe('salon.invitation_invalid');
});

test('a deleted account joins no team with a token it still has', async () => {
  const { salon, invite } = await newSalon();
  const { id } = await t.fixtures.hairdresser();
  const email = newEmail();
  await invite(email);
  await t.sql`UPDATE users SET status = 'deleted' WHERE id = ${id}`;
  const answer = await accept(codeSentTo(email), { userId: id, role: 'hairdresser' });
  expect(answer.statusCode).toBe(401);
  expect(await t.sql`SELECT 1 FROM salon_members WHERE salon_id = ${salon.id}`).toHaveLength(0);
});

test('a new code replaces the old one, and a withdrawn or expired one is dead', async () => {
  const { salon, owner, url, invite } = await newSalon();
  const email = newEmail();
  await invite(email);
  const old = codeSentTo(email);
  const again = await invite(email.toUpperCase());
  expect(again.statusCode).toBe(201);
  expect((await t.call('GET', url, owner)).json().total).toBe(1);
  expect((await find(old)).statusCode).toBe(404);
  const code = codeSentTo(again.json().email);
  expect((await find(code)).statusCode).toBe(200);

  const one = `${url}/${again.json().id}`;
  expect((await t.call('DELETE', one, (await newSalon()).owner)).statusCode).toBe(403);
  expect((await t.call('DELETE', one, owner)).statusCode).toBe(204);
  expect((await t.call('DELETE', one, owner)).statusCode).toBe(404);
  expect((await find(code)).json().code).toBe('salon.invitation_invalid');

  await invite(email);
  await t.sql`UPDATE email_invitations SET expires_at = now() - interval '1 minute'
    WHERE salon_id = ${salon.id}`;
  expect((await t.call('GET', url, owner)).json().total).toBe(0);
  expect((await find(codeSentTo(email))).statusCode).toBe(404);
  expect((await register(codeSentTo(email))).statusCode).toBe(404);
});

test('a deleted account leaves no invitation with its email', async () => {
  const { salon, invite } = await newSalon();
  const { id } = await t.fixtures.hairdresser();
  await invite(`${id}@example.com`);
  const as: As = { userId: id, role: 'hairdresser' };
  const gone = await t.call('DELETE', 'users/me', as, { confirmDeletion: true });
  expect(gone.statusCode).toBeLessThan(300);
  const rows = await t.sql`SELECT 1 FROM email_invitations WHERE salon_id = ${salon.id}`;
  expect(rows).toHaveLength(0);
});

test('one code used twice at once makes one account', async () => {
  const { salon, invite } = await newSalon();
  const email = newEmail();
  await invite(email);
  const code = codeSentTo(email);
  const answers = await Promise.all([register(code), register(code)]);
  expect(answers.map((res) => res.statusCode).filter((status) => status === 201)).toHaveLength(1);
  const rows = await t.sql`SELECT 1 FROM salon_members WHERE salon_id = ${salon.id}`;
  expect(rows).toHaveLength(1);
});

test('a full team invites nobody, and nobody joins one that filled up', async () => {
  const { owner, invite, team } = await newSalon();
  await t.fixtures.teamLimit(owner.userId, 1);
  const [first, second] = [newEmail(), newEmail()];
  await invite(first);
  await invite(second);
  expect((await register(codeSentTo(first))).statusCode).toBe(201);
  expect((await register(codeSentTo(second))).json().code).toBe('salon.team_full');
  expect((await team()).items).toHaveLength(1);
  // Nothing is left of the account, and the code still works once there is room.
  expect(await t.sql`SELECT 1 FROM users WHERE email = ${second}`).toHaveLength(0);
  expect((await find(codeSentTo(second))).statusCode).toBe(200);
  expect((await invite(newEmail())).json().code).toBe('plan.limit_reached');
});

test('only the owner of an open salon invites, and only who can join a team', async () => {
  const { salon, url, invite } = await newSalon();
  const { id } = await t.fixtures.hairdresser();
  const pro: As = { userId: id, role: 'hairdresser' };
  const email = newEmail();
  expect((await invite(email, (await newSalon()).owner)).statusCode).toBe(403);
  expect((await invite(email, pro)).statusCode).toBe(403);
  expect((await t.call('GET', url, (await newSalon()).owner)).statusCode).toBe(403);
  expect((await t.call('GET', url)).statusCode).toBe(401);
  expect((await invite('not an email')).statusCode).toBe(422);
  const client = await t.fixtures.user('client');
  expect((await invite(`${client}@example.com`)).json().code).toBe('auth.email_taken');

  await invite(email);
  const code = codeSentTo(email);
  expect((await accept(code)).statusCode).toBe(401);
  expect((await accept(code, { userId: client, role: 'client' })).statusCode).toBe(403);
  expect((await accept('WRONGONE', pro)).statusCode).toBe(404);
  expect((await register(code, { ...awa, password: 'short' })).statusCode).toBe(422);
  await t.sql`UPDATE salons SET status = 'suspended' WHERE id = ${salon.id}`;
  expect((await find(code)).statusCode).toBe(404);
  expect((await register(code)).statusCode).toBe(404);
  expect((await accept(code, pro)).statusCode).toBe(404);
  expect((await invite(newEmail())).statusCode).toBe(403);
});

test('what makes no sense is refused', async () => {
  const { owner, url } = await newSalon();
  const { id } = await t.fixtures.hairdresser();
  const pro: As = { userId: id, role: 'hairdresser' };
  expect((await t.call('GET', `${url}?limit=0`, owner)).statusCode).toBe(422);
  expect((await t.call('DELETE', `${url}/nope`, owner)).statusCode).toBe(422);
  expect((await t.call('GET', url, pro)).statusCode).toBe(403);
  expect((await t.call('DELETE', `${url}/${uuidv7()}`, pro)).statusCode).toBe(403);
  expect((await find('A'.repeat(41))).statusCode).toBe(422);
  expect((await t.call('POST', 'email-invitations/accept', pro, {})).statusCode).toBe(422);
});

test('the link keeps the code away from servers, and its page opens the app', async () => {
  const env = t.app.get<Env>(ENV);
  expect(joinLink({ ...env, PUBLIC_URL: 'https://api.example.com' }, 'ABCDEFGH')).toBe(
    'https://api.example.com/api/v2/join#ABCDEFGH',
  );
  const live = { ...process.env, NODE_ENV: 'production', PUBLIC_URL: 'http://api.example.com' };
  expect(() => loadEnv(live)).toThrow('PUBLIC_URL');
  expect(() => loadEnv({ ...live, PUBLIC_URL: undefined })).toThrow('PUBLIC_URL');
  const page = await t.get('join');
  expect(page.statusCode).toBe(200);
  expect(page.headers['content-type']).toBe('text/html; charset=utf-8');
  expect(page.body).toContain('braidsbookpro://open/join/invitation');
});
