import 'reflect-metadata';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import postgres from 'postgres';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { API_PREFIX } from '../src/app.js';
import { AppModule } from '../src/app.module.js';
import { AppError } from '../src/common/errors/app-error.js';
import { removeUnusedFile } from '../src/files/file.service.js';
import {
  SocialTokenVerifier,
  type VerifiedSocialToken,
} from '../src/firebase/social-token-verifier.js';
import { JobService } from '../src/jobs/jobs.service.js';
import { InMemoryMailer, Mailer } from '../src/mail/mailer.js';

class FakeVerifier extends SocialTokenVerifier {
  async verify(idToken: string): Promise<VerifiedSocialToken> {
    if (!idToken.startsWith('fake:')) throw new AppError('auth.invalid_social_token');
    return JSON.parse(idToken.slice(5)) as VerifiedSocialToken;
  }
}

const mailer = new InMemoryMailer();
let app: NestFastifyApplication;
let sql: postgres.Sql;
let ipCounter = 0;
const password = 'correct horse battery';
const hairstyleId = uuidv7();

const call = (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: unknown, token?: string) =>
  app.inject({
    method,
    url: `/api/v2/${url}`,
    ...(payload === undefined ? {} : { payload: payload as object }),
    headers: token ? { authorization: `Bearer ${token}` } : {},
    remoteAddress: `10.5.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`,
  });

const base = {
  firstName: 'Awa',
  lastName: 'Ndiaye',
  phone: '+237600000006',
  countryCode: 'CM',
  language: 'fr',
};

type Account = { id: string; email: string; token: string; refresh: string };

async function register(kind: 'client' | 'hairdresser' | 'salon-owner'): Promise<Account> {
  const email = `${uuidv7()}@example.com`;
  const extra =
    kind === 'hairdresser'
      ? {
          serviceMode: 'pro_place',
          bio: 'Tresses',
          place: { label: 'Douala', latitude: 4.05, longitude: 9.7, countryCode: 'CM' },
        }
      : kind === 'salon-owner'
        ? {
            salon: {
              name: 'Salon',
              phone: '+237600000007',
              email: `s-${uuidv7()}@example.com`,
              place: { label: 'Douala', latitude: 4.05, longitude: 9.7, countryCode: 'CM' },
            },
          }
        : {};
  const res = await call('POST', `auth/register/${kind}`, { ...base, email, password, ...extra });
  expect(res.statusCode).toBe(201);
  const body = res.json();
  return { id: body.user.id, email, token: body.accessToken, refresh: body.refreshToken };
}

async function bookingBetween(
  clientId: string,
  hairdresserId: string,
  startsAt: string,
  status = 'accepted',
) {
  const [row] = await sql`SELECT place_id FROM hairdressers WHERE user_id = ${hairdresserId}`;
  await sql`INSERT INTO reservations
    (id, client_id, hairdresser_id, hairstyle_id, starts_at, duration_minutes, price, mode, place_id, status)
    VALUES (${uuidv7()}, ${clientId}, ${hairdresserId}, ${hairstyleId}, ${startsAt}, 120, 15000,
      'pro_place', ${row?.place_id as string}, ${status})`;
}

const remove = (account: Account, payload: unknown = { password, confirmDeletion: true }) =>
  call('DELETE', 'users/me', payload, account.token);

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Mailer)
    .useValue(mailer)
    .overrideProvider(SocialTokenVerifier)
    .useClass(FakeVerifier)
    .compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  app.setGlobalPrefix(API_PREFIX);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  sql = postgres(process.env.DATABASE_URL as string, { max: 1, onnotice: () => {} });
  const adminId = uuidv7();
  await sql`INSERT INTO users (id, email) VALUES (${adminId}, ${`${adminId}@example.com`})`;
  await sql`INSERT INTO administrators (user_id, level) VALUES (${adminId}, 'admin')`;
  await sql`INSERT INTO hairstyles (id, created_by, is_official, name, type)
    VALUES (${hairstyleId}, ${adminId}, true, 'Box braids', 'braided')`;
});

afterAll(async () => {
  await sql.end();
  await app.close();
});

test('deleting needs a signed-in user, the confirmation flag and the right password', async () => {
  expect((await call('DELETE', 'users/me', { password, confirmDeletion: true })).statusCode).toBe(
    401,
  );
  const client = await register('client');
  expect((await remove(client, { password })).statusCode).toBe(422);
  const wrong = await remove(client, { password: 'not my password', confirmDeletion: true });
  expect(wrong.statusCode).toBe(403);
  expect(wrong.json().code).toBe('auth.password_incorrect');
  const missing = await remove(client, { confirmDeletion: true });
  expect(missing.json().code).toBe('auth.password_incorrect');
});

test('a deleted client is anonymised, signed out everywhere, and the email is free again', async () => {
  const client = await register('client');
  const res = await remove(client, {
    password,
    confirmDeletion: true,
    reason: 'not_need',
    details: 'bye',
  });
  expect(res.statusCode).toBe(204);

  const [user] = await sql`SELECT status, email, password_hash FROM users WHERE id = ${client.id}`;
  expect(user).toMatchObject({ status: 'deleted', email: `deleted-${client.id}@deleted.invalid` });
  expect(user?.password_hash).toBeNull();
  const [profile] =
    await sql`SELECT first_name, last_name, phone FROM user_profiles WHERE user_id = ${client.id}`;
  expect(profile).toEqual({ first_name: '', last_name: '', phone: null });
  expect(await sql`SELECT 1 FROM login_sessions WHERE user_id = ${client.id}`).toHaveLength(0);
  expect(await sql`SELECT 1 FROM referral_codes WHERE client_id = ${client.id}`).toHaveLength(0);

  expect((await call('POST', 'auth/login', { email: client.email, password })).statusCode).toBe(
    401,
  );
  expect((await call('POST', 'auth/refresh', { refreshToken: client.refresh })).statusCode).toBe(
    401,
  );
  expect(mailer.lastTo(client.email)?.subject).toBe('Votre compte a été supprimé');

  const [audit] =
    await sql`SELECT details FROM audit_log WHERE entity_id = ${client.id} AND action = 'account.deleted'`;
  expect(audit?.details).toEqual({ reason: 'not_need', details: 'bye' });

  const again = await call('POST', 'auth/register/client', {
    ...base,
    email: client.email,
    password,
  });
  expect(again.statusCode).toBe(201);
});

test('an upcoming reservation blocks deletion until it is cancelled; a past one never does', async () => {
  const client = await register('client');
  const hairdresser = await register('hairdresser');
  await bookingBetween(client.id, hairdresser.id, '2020-01-01T10:00:00Z', 'completed');
  await bookingBetween(client.id, hairdresser.id, '2099-01-01T10:00:00Z');

  const check = await call('GET', 'users/me/deletion-check', undefined, client.token);
  expect(check.json()).toMatchObject({
    upcomingReservations: 1,
    canDelete: false,
    requiresPassword: true,
  });
  const blocked = await remove(client);
  expect(blocked.statusCode).toBe(409);
  expect(blocked.json().code).toBe('account.deletion_blocked');

  // The hairdresser is blocked by the same booking.
  expect((await remove(hairdresser)).statusCode).toBe(409);

  await sql`UPDATE reservations SET status = 'cancelled' WHERE client_id = ${client.id} AND starts_at > now()`;
  expect((await remove(client)).statusCode).toBe(204);
  const kept = await sql`SELECT 1 FROM reservations WHERE client_id = ${client.id}`;
  expect(kept).toHaveLength(2);
});

test('a hairdresser loses bio, photos and salon links on deletion', async () => {
  const hairdresser = await register('hairdresser');
  const fileId = uuidv7();
  await sql`INSERT INTO files (id, storage_key, mime_type) VALUES (${fileId}, ${`k-${fileId}`}, 'image/jpeg')`;
  await sql`INSERT INTO hairdresser_photos (hairdresser_id, file_id) VALUES (${hairdresser.id}, ${fileId})`;
  expect((await remove(hairdresser)).statusCode).toBe(204);
  const [row] = await sql`SELECT bio FROM hairdressers WHERE user_id = ${hairdresser.id}`;
  expect(row?.bio).toBe('');
  expect(
    await sql`SELECT 1 FROM hairdresser_photos WHERE hairdresser_id = ${hairdresser.id}`,
  ).toHaveLength(0);
  await app.get(JobService).run(removeUnusedFile, { fileId });
  expect(await sql`SELECT 1 FROM files WHERE id = ${fileId}`).toHaveLength(0);
});

// A salon with one hairdresser, both kinds of invitation and a paid plan.
async function salonWithTeam() {
  const owner = await register('salon-owner');
  const member = await register('hairdresser');
  const invited = await register('hairdresser');
  const [salon] = await sql`SELECT id FROM salons WHERE owner_id = ${owner.id}`;
  const salonId = salon?.id as string;
  await sql`INSERT INTO salon_members (hairdresser_id, salon_id, staff_role_id)
    SELECT ${member.id}, ${salonId}, id FROM staff_roles WHERE name = 'junior_stylist'`;
  await sql`INSERT INTO salon_invitations (salon_id, hairdresser_id, invited_by, expires_at)
    VALUES (${salonId}, ${invited.id}, ${owner.id}, '2040-01-01')`;
  await sql`INSERT INTO email_invitations (id, salon_id, email, code_hash, invited_by, expires_at)
    VALUES (${uuidv7()}, ${salonId}, ${`${uuidv7()}@example.com`}, ${uuidv7()}, ${owner.id},
      '2040-01-01')`;
  const plan = uuidv7();
  await sql`INSERT INTO plans (id, code, price, currency) VALUES (${plan}, ${plan}, 900, 'EUR')`;
  await sql`INSERT INTO billing_customers (user_id, stripe_customer_id)
    VALUES (${owner.id}, ${owner.id})`;
  await sql`INSERT INTO subscriptions (id, user_id, plan_id, stripe_subscription_id, status,
      current_period_start, current_period_end)
    VALUES (${uuidv7()}, ${owner.id}, ${plan}, ${`sub_${owner.id}`}, 'active', '2020-01-01',
      '2040-01-01')`;
  return { owner, member, salonId };
}

test('deleting a salon owner closes the salon, empties its team and ends the plan', async () => {
  const { owner, member, salonId } = await salonWithTeam();
  const check = await call('GET', 'users/me/deletion-check', undefined, owner.token);
  expect(check.json()).toMatchObject({
    activeSalon: true,
    liveSubscription: true,
    canDelete: true,
  });
  expect((await remove(owner)).statusCode).toBe(204);

  const [salon] = await sql`SELECT status, phone, email, description FROM salons
    WHERE id = ${salonId}`;
  expect(salon).toEqual({
    status: 'closed',
    phone: '',
    email: `deleted-${salonId}@deleted.invalid`,
    description: '',
  });
  for (const table of ['salon_members', 'salon_invitations', 'email_invitations']) {
    expect(await sql`SELECT 1 FROM ${sql(table)} WHERE salon_id = ${salonId}`).toHaveLength(0);
  }
  const [plan] = await sql`SELECT status FROM subscriptions WHERE user_id = ${owner.id}`;
  expect(plan?.status).toBe('canceled');
  // Nothing calls Stripe yet: what was paid for is written down, to be stopped there.
  const [log] = await sql`SELECT details FROM audit_log
    WHERE action = 'account.deleted' AND entity_id = ${owner.id}`;
  expect(log?.details.stripeSubscriptions).toEqual([`sub_${owner.id}`]);
  const notices = await sql`SELECT data->'notice'->>'kind' AS kind FROM pgboss.job
    WHERE name = 'account.notice' AND data->>'userId' = ${member.id}`;
  expect(notices.map(({ kind }) => kind)).toContain('salon_member_removed');
});

test('a style a member had proposed goes with the salon, and so do its pictures', async () => {
  const { owner, member } = await salonWithTeam();
  const styleId = uuidv7();
  const fileId = uuidv7();
  await sql`INSERT INTO hairstyles (id, created_by, name) VALUES (${styleId}, ${member.id}, ${styleId})`;
  await sql`INSERT INTO files (id, storage_key, mime_type) VALUES (${fileId}, ${`k-${fileId}`}, 'image/jpeg')`;
  await sql`INSERT INTO hairstyle_images (hairstyle_id, file_id) VALUES (${styleId}, ${fileId})`;
  await sql`INSERT INTO service_proposals (id, hairdresser_id, hairstyle_id, price, duration_minutes)
    VALUES (${uuidv7()}, ${member.id}, ${styleId}, 5000, 60)`;
  expect((await remove(owner)).statusCode).toBe(204);
  expect(await sql`SELECT 1 FROM hairstyles WHERE id = ${styleId}`).toHaveLength(0);
});

test('a booking at the salon keeps the owner, the salon and the team as they are', async () => {
  const { owner, member, salonId } = await salonWithTeam();
  const client = await register('client');
  await bookingBetween(client.id, member.id, '2040-01-01T10:00:00Z');
  await sql`UPDATE reservations SET salon_id = ${salonId} WHERE hairdresser_id = ${member.id}`;
  expect((await remove(owner)).json().code).toBe('account.deletion_blocked');
  const [salon] = await sql`SELECT status FROM salons WHERE id = ${salonId}`;
  expect(salon?.status).toBe('active');
  expect(await sql`SELECT 1 FROM salon_members WHERE salon_id = ${salonId}`).toHaveLength(1);
});

test('an open order blocks deletion', async () => {
  const buyer = await register('client');
  const seller = await register('client');
  const orderId = uuidv7();
  await sql`INSERT INTO orders (id, buyer_id, seller_id, fulfillment, status)
    VALUES (${orderId}, ${buyer.id}, ${seller.id}, 'pickup', 'pending')`;
  const check = await call('GET', 'users/me/deletion-check', undefined, seller.token);
  expect(check.json()).toMatchObject({ openOrders: 1, canDelete: false });
  expect((await remove(buyer)).statusCode).toBe(409);
  await sql`UPDATE orders SET status = 'delivered' WHERE id = ${orderId}`;
  expect((await remove(buyer)).statusCode).toBe(204);
});

test('a social account deletes without a password', async () => {
  const token = {
    provider: 'google',
    providerUserId: `g-${uuidv7()}`,
    email: `${uuidv7()}@gmail.com`,
    emailVerified: true,
  };
  const idToken = `fake:${JSON.stringify(token)}`;
  const created = await call('POST', 'auth/social/register/client', { idToken, ...base });
  const accessToken = created.json().accessToken as string;
  const check = await call('GET', 'users/me/deletion-check', undefined, accessToken);
  expect(check.json().requiresPassword).toBe(false);
  const res = await call('DELETE', 'users/me', { confirmDeletion: true }, accessToken);
  expect(res.statusCode).toBe(204);
  const signIn = await call('POST', 'auth/social', { idToken });
  expect(signIn.json().code).toBe('auth.social_signup_required');
});
