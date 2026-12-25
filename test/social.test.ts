import 'reflect-metadata';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import postgres from 'postgres';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { API_PREFIX } from '../src/app.js';
import { AppModule } from '../src/app.module.js';
import { AppError } from '../src/common/errors/app-error.js';
import {
  SocialTokenVerifier,
  type VerifiedSocialToken,
} from '../src/firebase/social-token-verifier.js';
import { PasswordResetService } from '../src/identity/password-reset.service.js';
import { SocialAuthService } from '../src/identity/social-auth.service.js';
import { VerificationCodesService } from '../src/identity/verification-codes.service.js';

// Tokens in these tests are "fake:" plus the JSON the verifier should return.
class FakeVerifier extends SocialTokenVerifier {
  async verify(idToken: string): Promise<VerifiedSocialToken> {
    if (!idToken.startsWith('fake:')) throw new AppError('auth.invalid_social_token');
    const token = JSON.parse(idToken.slice(5)) as Omit<VerifiedSocialToken, 'provider'> & {
      provider: string;
    };
    if (token.provider === 'password') throw new AppError('auth.social_provider_unsupported');
    return token as VerifiedSocialToken;
  }
}

let app: NestFastifyApplication;
let sql: postgres.Sql;
let ipCounter = 0;

function fakeToken(overrides: Partial<VerifiedSocialToken> = {}) {
  const token = {
    provider: 'google',
    providerUserId: `g-${uuidv7()}`,
    email: `${uuidv7()}@gmail.com`,
    emailVerified: true,
    ...overrides,
  };
  return { token, idToken: `fake:${JSON.stringify(token)}` };
}

const send = (url: string, payload: unknown) =>
  app.inject({
    method: 'POST',
    url: `/api/v2/auth/${url}`,
    payload: payload as object,
    remoteAddress: `10.3.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`,
  });

const profile = {
  firstName: 'Awa',
  lastName: 'Ndiaye',
  phone: '+237600000004',
  countryCode: 'CM',
  language: 'fr',
};

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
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
});

afterAll(async () => {
  await sql.end();
  await app.close();
});

test('an unknown social account must complete sign-up, then signs in', async () => {
  const { idToken, token } = fakeToken();
  const first = await send('social', { idToken });
  expect(first.statusCode).toBe(404);
  expect(first.json().code).toBe('auth.social_signup_required');

  const created = await send('social/register/client', { idToken, ...profile });
  expect(created.statusCode).toBe(201);
  expect(created.json().user).toMatchObject({
    email: token.email,
    role: 'client',
    emailVerified: true,
  });
  const id = created.json().user.id;
  const [row] = await sql`SELECT password_hash FROM users WHERE id = ${id}`;
  expect(row?.password_hash).toBeNull();
  const links = await sql`SELECT 1 FROM social_logins
    WHERE user_id = ${id} AND provider = 'google' AND provider_user_id = ${token.providerUserId}`;
  expect(links).toHaveLength(1);

  const again = await send('social', { idToken });
  expect(again.statusCode).toBe(200);
  expect(again.json().user.id).toBe(id);
});

test('a social sign-in links to the existing account with the same verified email', async () => {
  const email = `${uuidv7()}@gmail.com`;
  const registered = await send('register/client', {
    ...profile,
    email,
    password: 'correct horse battery',
  });
  const { idToken, token } = fakeToken({ email });
  const res = await send('social', { idToken });
  expect(res.statusCode).toBe(200);
  expect(res.json().user.id).toBe(registered.json().user.id);
  const links =
    await sql`SELECT 1 FROM social_logins WHERE provider_user_id = ${token.providerUserId}`;
  expect(links).toHaveLength(1);
});

test('a social sign-in to an unverified account ends its password and sessions', async () => {
  const email = `${uuidv7()}@gmail.com`;
  const password = 'chosen by someone else';
  const registered = await send('register/client', { ...profile, email, password });
  const { refreshToken } = registered.json();
  const { idToken } = fakeToken({ email });

  const res = await send('social', { idToken });
  expect(res.statusCode).toBe(200);
  expect(res.json().user).toMatchObject({ id: registered.json().user.id, emailVerified: true });
  const [row] = await sql`SELECT password_hash, email_verified FROM users WHERE email = ${email}`;
  expect(row).toMatchObject({ password_hash: null, email_verified: true });
  expect((await send('login', { email, password })).json().code).toBe('auth.invalid_credentials');
  expect((await send('refresh', { refreshToken })).statusCode).toBe(401);
  expect((await send('refresh', { refreshToken: res.json().refreshToken })).statusCode).toBe(200);
});

test('a social sign-in to a verified account keeps its password', async () => {
  const email = `${uuidv7()}@gmail.com`;
  const password = 'correct horse battery';
  await send('register/client', { ...profile, email, password });
  await sql`UPDATE users SET email_verified = true WHERE email = ${email}`;
  expect((await send('social', { idToken: fakeToken({ email }).idToken })).statusCode).toBe(200);
  expect((await send('login', { email, password })).statusCode).toBe(200);
});

test('a refused social sign-in leaves an unverified account as it was', async () => {
  const email = `${uuidv7()}@gmail.com`;
  const password = 'correct horse battery';
  await send('register/client', { ...profile, email, password });
  await sql`UPDATE users SET status = 'blocked' WHERE email = ${email}`;
  const res = await send('social', { idToken: fakeToken({ email }).idToken });
  expect(res.json().code).toBe('auth.account_blocked');
  const [row] = await sql`SELECT password_hash, email_verified FROM users WHERE email = ${email}`;
  expect(row?.password_hash).not.toBeNull();
  expect(row?.email_verified).toBe(false);
  const links = await sql`SELECT 1 FROM social_logins s JOIN users u ON u.id = s.user_id
    WHERE u.email = ${email}`;
  expect(links).toHaveLength(0);
});

test('a reset that lands during a social sign-in keeps its new password', async () => {
  const email = `${uuidv7()}@gmail.com`;
  await send('register/client', { ...profile, email, password: 'chosen by someone else' });
  type Linker = { link: (user: { id: string }, token: unknown) => Promise<boolean> };
  const service = app.get(SocialAuthService) as unknown as Linker;
  const link = service.link.bind(service);
  // The reset finishes after the sign-in read the account and before it links the provider.
  service.link = async (user, token) => {
    const code = await app.get(VerificationCodesService).issue(user.id, 'password_reset');
    await app.get(PasswordResetService).confirm(email, code, 'set by the reset');
    return link(user, token);
  };
  try {
    const res = await send('social', { idToken: fakeToken({ email }).idToken });
    expect(res.statusCode).toBe(200);
    expect(res.json().user.emailVerified).toBe(true);
  } finally {
    service.link = link;
  }
  expect((await send('login', { email, password: 'set by the reset' })).statusCode).toBe(200);
});

test('an unverified or missing email is refused', async () => {
  const unverified = fakeToken({ emailVerified: false });
  expect((await send('social', { idToken: unverified.idToken })).json().code).toBe(
    'auth.social_email_unverified',
  );
  const noEmail = fakeToken({ email: undefined });
  expect(
    (await send('social/register/client', { idToken: noEmail.idToken, ...profile })).statusCode,
  ).toBe(422);
});

test('invalid tokens and unsupported providers are refused', async () => {
  const invalid = await send('social', { idToken: 'x'.repeat(40) });
  expect(invalid.statusCode).toBe(401);
  expect(invalid.json().code).toBe('auth.invalid_social_token');
  const password = fakeToken({ provider: 'password' as 'google' });
  const res = await send('social', { idToken: password.idToken });
  expect(res.json().code).toBe('auth.social_provider_unsupported');
});

test('an Apple hairdresser registers with a place and the email of the token', async () => {
  const { idToken, token } = fakeToken({
    provider: 'apple',
    email: `${uuidv7()}@privaterelay.appleid.com`,
  });
  const res = await send('social/register/hairdresser', {
    idToken,
    ...profile,
    serviceMode: 'pro_place',
    place: { label: 'Douala', latitude: 4.05, longitude: 9.7, countryCode: 'CM' },
  });
  expect(res.statusCode).toBe(201);
  expect(res.json().user).toMatchObject({ role: 'hairdresser', email: token.email });
  const [link] =
    await sql`SELECT provider FROM social_logins WHERE user_id = ${res.json().user.id}`;
  expect(link?.provider).toBe('apple');
});

test('a blocked user cannot sign in with a social account', async () => {
  const { idToken } = fakeToken();
  const created = await send('social/register/client', { idToken, ...profile });
  await sql`UPDATE users SET status = 'blocked' WHERE id = ${created.json().user.id}`;
  const res = await send('social', { idToken });
  expect(res.json().code).toBe('auth.account_blocked');
});

test('a social account has no password to sign in with', async () => {
  const { idToken, token } = fakeToken();
  await send('social/register/client', { idToken, ...profile });
  const res = await send('login', { email: token.email, password: 'whatever password' });
  expect(res.json().code).toBe('auth.invalid_credentials');
});

test('the social sign-up body cannot set an email or password', async () => {
  const { idToken } = fakeToken();
  const other = `${uuidv7()}@gmail.com`;
  const res = await send('social/register/client', {
    idToken,
    ...profile,
    email: other,
    password: 'abcdefgh',
  });
  expect(res.statusCode).toBe(201);
  expect(res.json().user.email).not.toBe(other);
});
