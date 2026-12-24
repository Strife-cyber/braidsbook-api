import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import postgres from 'postgres';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { PlanService } from '../src/subscriptions/plan.service.js';

let app: NestFastifyApplication;
let sql: postgres.Sql;
const hairstyleId = uuidv7();
let counter = 0;

const place = {
  label: 'Douala, Cameroun',
  latitude: 4.05,
  longitude: 9.7,
  countryCode: 'CM',
  googlePlaceId: `g-${uuidv7()}`,
};

function person(overrides: Record<string, unknown> = {}) {
  counter += 1;
  const tag = `${uuidv7()}${counter}`;
  return {
    email: `${tag}@Example.com`,
    password: 'correct horse battery',
    firstName: 'Awa',
    lastName: 'Ndiaye',
    phone: `+2376${String(counter).padStart(8, '0')}`,
    countryCode: 'CM',
    language: 'fr',
    ...overrides,
  };
}

// Each request comes from its own IP so the registration rate limit does not interfere.
let ipCounter = 0;
const post = (
  url: string,
  payload: unknown,
  headers: Record<string, string> = {},
  remoteAddress = `10.0.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`,
) =>
  app.inject({
    method: 'POST',
    url: `/api/v2/auth/register/${url}`,
    payload: payload as object,
    headers,
    remoteAddress,
  });

beforeAll(async () => {
  app = await createApp(false);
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

test('a client registers and receives a session, a referral code and no places', async () => {
  const body = person();
  const res = await post('client', body);
  expect(res.statusCode).toBe(201);
  const json = res.json();
  expect(json.user).toMatchObject({
    email: body.email.toLowerCase(),
    role: 'client',
    emailVerified: false,
    language: 'fr',
  });
  expect(json.accessToken).toBeTypeOf('string');
  expect(json.refreshToken).toBeTypeOf('string');
  const [code] = await sql`SELECT code FROM referral_codes WHERE client_id = ${json.user.id}`;
  expect(code?.code).toHaveLength(8);
  const [row] = await sql`SELECT password_hash FROM users WHERE id = ${json.user.id}`;
  expect(row?.password_hash).toMatch(/^\$argon2id\$/);
});

test('a valid referral code links the sponsor, an unknown one is ignored', async () => {
  const sponsor = (await post('client', person())).json().user.id;
  const [sponsorRow] = await sql`SELECT code FROM referral_codes WHERE client_id = ${sponsor}`;
  const code = String(sponsorRow?.code);
  const linked = (await post('client', person({ referralCode: code.toLowerCase() }))).json();
  const [ref] = await sql`SELECT sponsor_id FROM referrals WHERE referred_id = ${linked.user.id}`;
  expect(ref?.sponsor_id).toBe(sponsor);
  const ignored = await post('client', person({ referralCode: 'NOSUCH12' }));
  expect(ignored.statusCode).toBe(201);
});

test('invalid input is a validation problem with per-field errors', async () => {
  const res = await post('client', person({ email: 'nope', password: 'short', countryCode: 'C' }));
  expect(res.statusCode).toBe(422);
  const body = res.json();
  expect(body.code).toBe('common.validation_failed');
  expect(body.errors.map((e: { field: string }) => e.field)).toEqual(
    expect.arrayContaining(['email', 'password', 'countryCode']),
  );
});

test('a taken email is refused, in the requested language', async () => {
  const first = person();
  expect((await post('client', first)).statusCode).toBe(201);
  const res = await post('client', person({ email: first.email.toUpperCase() }), {
    'accept-language': 'en',
  });
  expect(res.statusCode).toBe(409);
  expect(res.json()).toMatchObject({ code: 'auth.email_taken', title: 'Email already in use' });
});

test('a client needs only an email and a password, and has no phone', async () => {
  const email = `ines.martin+${uuidv7()}@example.com`;
  const res = await post('client', {
    email,
    password: 'correct horse battery',
    countryCode: 'CA',
    language: 'fr',
  });
  expect(res.statusCode).toBe(201);
  expect(res.json().user).toMatchObject({ firstName: 'Ines', lastName: '', phone: null });
  const [row] = await sql`SELECT first_name, last_name, phone FROM user_profiles
    WHERE user_id = ${res.json().user.id}`;
  expect(row).toEqual({ first_name: 'Ines', last_name: '', phone: null });
});

test('a client who tells their name keeps it, and a phone is not stored', async () => {
  const res = await post('client', person());
  expect(res.json().user).toMatchObject({ firstName: 'Awa', lastName: 'Ndiaye', phone: null });
});

test('a professional needs no phone, and two accounts can share one', async () => {
  const base = { serviceMode: 'pro_place', place };
  const { phone, ...without } = person();
  const none = await post('hairdresser', { ...without, ...base });
  expect(none.statusCode).toBe(201);
  expect(none.json().user.phone).toBeNull();
  for (const body of [person({ phone }), person({ phone })]) {
    const res = await post('hairdresser', { ...body, ...base });
    expect(res.statusCode).toBe(201);
    expect(res.json().user.phone).toBe(phone);
  }
});

test('an unsupported country is refused and nothing is created', async () => {
  const body = person({ countryCode: 'ZZ' });
  const res = await post('client', body);
  expect(res.statusCode).toBe(422);
  expect(res.json().code).toBe('registration.country_unsupported');
  const rows = await sql`SELECT 1 FROM users WHERE email = ${body.email.toLowerCase()}`;
  expect(rows).toHaveLength(0);
});

test('a hairdresser registers with a place, weekly hours and starter services', async () => {
  const res = await post('hairdresser', {
    ...person(),
    serviceMode: 'both',
    travelFee: { amount: 1000, currency: 'XAF' },
    bio: 'Tresses africaines',
    place,
    weeklyHours: [
      { weekday: 'monday', startTime: '08:00', endTime: '18:00' },
      { weekday: 'tuesday', startTime: '09:00', endTime: '17:00' },
    ],
    services: [{ hairstyleId, price: { amount: 15000, currency: 'XAF' }, durationMinutes: 240 }],
  });
  expect(res.statusCode).toBe(201);
  const id = res.json().user.id;
  expect(res.json().user.role).toBe('hairdresser');
  const [h] = await sql`SELECT h.service_mode, h.travel_fee, p.timezone, p.country_code
    FROM hairdressers h JOIN places p ON p.id = h.place_id WHERE h.user_id = ${id}`;
  expect(h).toMatchObject({ service_mode: 'both', timezone: 'Africa/Douala', country_code: 'CM' });
  expect(Number(h?.travel_fee)).toBe(1000);
  const hours = await sql`SELECT 1 FROM calendar_weekly_hours w
    JOIN hairdressers h ON h.calendar_id = w.calendar_id WHERE h.user_id = ${id}`;
  expect(hours).toHaveLength(2);
  const services =
    await sql`SELECT price, duration_minutes FROM hairdresser_services WHERE hairdresser_id = ${id}`;
  expect(services).toHaveLength(1);
  expect(Number(services[0]?.price)).toBe(15000);
});

test('two hairdressers in the same Google place share one place row', async () => {
  const base = { serviceMode: 'pro_place', place };
  const a = await post('hairdresser', { ...person(), ...base });
  const b = await post('hairdresser', { ...person(), ...base });
  expect(a.statusCode).toBe(201);
  expect(b.statusCode).toBe(201);
  const rows = await sql`SELECT DISTINCT place_id FROM hairdressers
    WHERE user_id IN (${a.json().user.id}, ${b.json().user.id})`;
  expect(rows).toHaveLength(1);
});

test('a hairdresser with a wrong currency or an unknown hairstyle creates nothing', async () => {
  const wrongCurrency = person();
  const res = await post('hairdresser', {
    ...wrongCurrency,
    serviceMode: 'pro_place',
    place,
    services: [{ hairstyleId, price: { amount: 4500, currency: 'CAD' }, durationMinutes: 60 }],
  });
  expect(res.json().code).toBe('registration.currency_mismatch');
  const unknown = person();
  const res2 = await post('hairdresser', {
    ...unknown,
    serviceMode: 'pro_place',
    place,
    services: [
      { hairstyleId: uuidv7(), price: { amount: 4500, currency: 'XAF' }, durationMinutes: 60 },
    ],
  });
  expect(res2.json().code).toBe('registration.unknown_hairstyle');
  const rows =
    await sql`SELECT 1 FROM users WHERE email IN (${wrongCurrency.email.toLowerCase()}, ${unknown.email.toLowerCase()})`;
  expect(rows).toHaveLength(0);
});

test('a hairdresser needs a service mode and a place', async () => {
  const res = await post('hairdresser', person());
  expect(res.statusCode).toBe(422);
  expect(res.json().errors.map((e: { field: string }) => e.field)).toEqual(
    expect.arrayContaining(['serviceMode', 'place']),
  );
});

test('a salon owner registers with the salon, its place and opening hours', async () => {
  const res = await post('salon-owner', {
    ...person({ countryCode: 'CA', phone: '+14185550101' }),
    salon: {
      name: 'Salon Afro Chic',
      phone: '+14185550102',
      email: `salon-${uuidv7()}@example.com`,
      place: { label: 'Québec, QC', latitude: 46.81, longitude: -71.21, countryCode: 'CA' },
      openingHours: [{ weekday: 'friday', startTime: '10:00', endTime: '19:00' }],
    },
  });
  expect(res.statusCode).toBe(201);
  const id = res.json().user.id;
  expect(res.json().user.role).toBe('salon_owner');
  const [salon] =
    await sql`SELECT s.name, p.timezone FROM salons s JOIN places p ON p.id = s.place_id
    WHERE s.owner_id = ${id}`;
  expect(salon).toMatchObject({ name: 'Salon Afro Chic', timezone: 'America/Toronto' });
});

const salonIn = (more: object) => ({
  name: 'Maison Tresse',
  place: { label: 'Québec, QC', latitude: 46.81, longitude: -71.21, countryCode: 'CA' },
  ...more,
});

test('a salon opens with its services, without a phone, and never shows the sign-in email', async () => {
  const { phone, ...owner } = person({ countryCode: 'CA' });
  const price = { amount: 8000, currency: 'CAD' };
  const res = await post('salon-owner', {
    ...owner,
    salon: salonIn({ services: [{ hairstyleId, price, durationMinutes: 120 }] }),
  });
  expect(res.statusCode).toBe(201);
  expect(res.json().user.phone).toBeNull();
  const rows = await sql`SELECT s.phone, s.email, v.hairstyle_id, v.price::int, v.duration_minutes
    FROM salons s JOIN salon_services v ON v.salon_id = s.id WHERE s.owner_id = ${res.json().user.id}`;
  expect(rows).toEqual([
    {
      phone: '',
      email: '',
      hairstyle_id: hairstyleId,
      price: 8000,
      duration_minutes: 120,
    },
  ]);
});

test('a salon with a price in another currency, or an unknown hairstyle, creates nothing', async () => {
  const service = {
    hairstyleId,
    price: { amount: 8000, currency: 'CAD' },
    durationMinutes: 120,
  };
  const cases = [
    [{ ...service, price: { amount: 8000, currency: 'EUR' } }, 'registration.currency_mismatch'],
    [{ ...service, hairstyleId: uuidv7() }, 'registration.unknown_hairstyle'],
  ] as const;
  for (const [wrong, code] of cases) {
    const owner = person({ countryCode: 'CA' });
    const res = await post('salon-owner', { ...owner, salon: salonIn({ services: [wrong] }) });
    expect(res.json().code).toBe(code);
    const rows = await sql`SELECT 1 FROM users WHERE email = ${owner.email.toLowerCase()}`;
    expect(rows).toHaveLength(0);
  }
});

test('prices are in the money of the saved place, whatever country the request says', async () => {
  const known = { ...place, googlePlaceId: `g-${uuidv7()}` };
  expect(
    (await post('salon-owner', { ...person(), salon: salonIn({ place: known }) })).statusCode,
  ).toBe(201);
  const inCanada = (currency: string) =>
    post('salon-owner', {
      ...person(),
      salon: salonIn({
        place: { ...known, countryCode: 'CA' },
        services: [{ hairstyleId, price: { amount: 8000, currency }, durationMinutes: 120 }],
      }),
    });
  expect((await inCanada('CAD')).json().code).toBe('registration.currency_mismatch');
  expect((await inCanada('XAF')).statusCode).toBe(201);
});

test('a price or a travel fee below zero is a wrong field, not an error of ours', async () => {
  const minus = { amount: -1, currency: 'XAF' };
  const services = [{ hairstyleId, price: minus, durationMinutes: 120 }];
  const salon = await post('salon-owner', { ...person(), salon: salonIn({ place, services }) });
  const alone = { ...person(), serviceMode: 'both', place, travelFee: minus };
  for (const res of [salon, await post('hairdresser', alone)]) {
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe('common.validation_failed');
  }
});

test('nobody signs up with more services than their plan allows', async () => {
  // Another file must not meet a free plan with a limit, so only this answer changes.
  const limits = vi.spyOn(app.get(PlanService), 'limits');
  limits.mockImplementation(async (_db, ids) => new Map(ids.map((id) => [id, 0])));
  const services = [
    { hairstyleId, price: { amount: 8000, currency: 'XAF' }, durationMinutes: 120 },
  ];
  const salon = await post('salon-owner', { ...person(), salon: salonIn({ place, services }) });
  const alone = await post('hairdresser', { ...person(), serviceMode: 'both', place, services });
  const without = await post('salon-owner', { ...person(), salon: salonIn({ place }) });
  limits.mockRestore();
  expect(salon.json().code).toBe('plan.limit_reached');
  expect(alone.json().code).toBe('plan.limit_reached');
  expect(without.statusCode).toBe(201);
});

test('registration is rate limited per IP', async () => {
  const results = [];
  for (let i = 0; i < 7; i++)
    results.push((await post('client', { bad: true }, {}, '10.9.9.9')).statusCode);
  expect(results).toContain(429);
});
