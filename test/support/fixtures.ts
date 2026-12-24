import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import postgres from 'postgres';
import { uuidv7 } from 'uuidv7';
import { createApp } from '../../src/app.js';
import { AccessTokenService } from '../../src/auth/access-token.service.js';
import { ADMIN_LEVELS, APP_ROLES, type RoleName } from '../../src/auth/roles.js';

const ROLE_IDS = { client: 1, hairdresser: 2, salon_owner: 3 };

// An administrator made this way is a staff account: no app role.
export const claimsOf = (role: RoleName) => ({
  role: APP_ROLES.find((name) => name === role) ?? null,
  adminLevel: ADMIN_LEVELS.find((name) => name === role) ?? null,
});

type HairdresserInput = {
  firstName?: string;
  lastName?: string;
  mode?: 'client_home' | 'pro_place' | 'both';
  latitude?: number;
  longitude?: number;
  country?: 'FR' | 'CA' | 'CM';
  hours?: boolean;
  createdAt?: string;
};

// Rows written straight to the shared test database, for the read endpoints.
export class Fixtures {
  constructor(readonly sql: postgres.Sql) {}

  async user(role: RoleName, firstName = 'Awa', lastName = 'Ndiaye', createdAt = '2026-01-01') {
    const id = uuidv7();
    const { role: appRole, adminLevel } = claimsOf(role);
    await this.sql`INSERT INTO users (id, email, role_id, created_at)
      VALUES (${id}, ${`${id}@example.com`}, ${appRole && ROLE_IDS[appRole]}, ${createdAt})`;
    if (adminLevel) {
      await this.sql`INSERT INTO administrators (user_id, level) VALUES (${id}, ${adminLevel})`;
    }
    await this
      .sql`INSERT INTO user_profiles (user_id, first_name, last_name, phone, country_code, language)
      VALUES (${id}, ${firstName}, ${lastName}, '+33600000000', 'FR', 'fr')`;
    return id;
  }

  async place(latitude: number, longitude: number, country = 'FR', label = 'Somewhere') {
    const id = uuidv7();
    await this.sql`INSERT INTO places (id, label, location, country_code, timezone)
      VALUES (${id}, ${label}, ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography,
        ${country}, 'Europe/Paris')`;
    return id;
  }

  async calendar(hours = true) {
    const id = uuidv7();
    await this.sql`INSERT INTO calendars (id) VALUES (${id})`;
    if (hours) {
      await this.sql`INSERT INTO calendar_weekly_hours (calendar_id, weekday, start_time, end_time)
        VALUES (${id}, 'tuesday', '09:00', '12:00'), (${id}, 'monday', '13:00', '18:00'),
          (${id}, 'monday', '09:00', '12:00')`;
    }
    return id;
  }

  async hairdresser(input: HairdresserInput = {}) {
    const id = await this.user('hairdresser', input.firstName, input.lastName, input.createdAt);
    const placeId = await this.place(input.latitude ?? 0, input.longitude ?? 0, input.country);
    const calendarId = await this.calendar(input.hours);
    await this
      .sql`INSERT INTO hairdressers (user_id, service_mode, travel_fee, bio, place_id, calendar_id)
      VALUES (${id}, ${input.mode ?? 'pro_place'}, 500, 'Bio', ${placeId}, ${calendarId})`;
    return { id, placeId, calendarId };
  }

  async salon(input: { name?: string; latitude?: number; longitude?: number } = {}) {
    const ownerId = await this.user('salon_owner', 'Owner', 'One');
    const id = uuidv7();
    const placeId = await this.place(input.latitude ?? 0, input.longitude ?? 0);
    const calendarId = await this.calendar();
    await this
      .sql`INSERT INTO salons (id, owner_id, name, description, phone, email, place_id, calendar_id)
      VALUES (${id}, ${ownerId}, ${input.name ?? 'Salon'}, 'Nice salon', '+33100000000',
        ${`${id}@example.com`}, ${placeId}, ${calendarId})`;
    return { id, ownerId, placeId, calendarId };
  }

  async member(salonId: string, hairdresserId: string, status = 'active') {
    await this.sql`INSERT INTO salon_members (hairdresser_id, salon_id, staff_role_id, status)
      VALUES (${hairdresserId}, ${salonId}, 3, ${status})`;
  }

  // The plan of a salon owner that allows so many active members.
  async teamLimit(ownerId: string, amount: number) {
    const plan = uuidv7();
    await this
      .sql`INSERT INTO plans (id, code, price, currency) VALUES (${plan}, ${plan}, 900, 'EUR')`;
    await this.sql`INSERT INTO plan_limits (plan_id, resource, max_amount)
      VALUES (${plan}, 'team_members', ${amount})`;
    await this
      .sql`INSERT INTO billing_customers (user_id, stripe_customer_id) VALUES (${ownerId}, ${ownerId})`;
    await this.sql`INSERT INTO subscriptions (id, user_id, plan_id, stripe_subscription_id, status,
        current_period_start, current_period_end)
      VALUES (${uuidv7()}, ${ownerId}, ${plan}, ${plan}, 'active', '2020-01-01', '2040-01-01')`;
  }

  async hairstyle(name: string, official = true) {
    const id = uuidv7();
    const author = await this.user('admin');
    await this.sql`INSERT INTO hairstyles (id, created_by, is_official, name, description, type)
      VALUES (${id}, ${author}, ${official}, ${name}, 'Described', 'braided')`;
    return id;
  }

  async service(hairdresserId: string, hairstyleId: string, price = 4500) {
    const id = uuidv7();
    await this
      .sql`INSERT INTO hairdresser_services (id, hairdresser_id, hairstyle_id, price, duration_minutes)
      VALUES (${id}, ${hairdresserId}, ${hairstyleId}, ${price}, 90)`;
    return id;
  }

  async salonService(salonId: string, hairstyleId: string, staff: string[] = [], price = 6000) {
    const id = uuidv7();
    await this.sql`INSERT INTO salon_services (id, salon_id, hairstyle_id, price, duration_minutes)
      VALUES (${id}, ${salonId}, ${hairstyleId}, ${price}, 120)`;
    for (const hairdresserId of staff) {
      await this
        .sql`INSERT INTO salon_service_hairdressers (service_id, hairdresser_id, price, duration_minutes)
        VALUES (${id}, ${hairdresserId}, ${price + 500}, 150)`;
    }
    return id;
  }

  async file(storageKey = `test/${uuidv7()}.webp`, mimeType = 'image/webp') {
    const id = uuidv7();
    await this.sql`INSERT INTO files (id, storage_key, mime_type)
      VALUES (${id}, ${storageKey}, ${mimeType})`;
    return { id, url: `http://localhost:9000/braidsbook/${storageKey}` };
  }

  // Completed bookings never overlap-check, so they can share a start time.
  async booking(input: {
    clientId: string;
    hairdresserId: string;
    hairstyleId: string;
    placeId: string;
    salonId?: string;
    rating?: number;
    comment?: string;
    reviewedAt?: string;
    startsAt?: string;
    status?: string;
  }) {
    const id = uuidv7();
    await this.sql`INSERT INTO reservations (id, client_id, hairdresser_id, salon_id, hairstyle_id,
        starts_at, duration_minutes, price, mode, place_id, status)
      VALUES (${id}, ${input.clientId}, ${input.hairdresserId}, ${input.salonId ?? null},
        ${input.hairstyleId}, ${input.startsAt ?? '2026-02-01T10:00:00Z'}, 60, 4500, 'pro_place',
        ${input.placeId}, ${input.status ?? 'completed'})`;
    if (input.rating) {
      await this.sql`INSERT INTO reviews (reservation_id, rating, comment, created_at)
        VALUES (${id}, ${input.rating}, ${input.comment ?? ''}, ${input.reviewedAt ?? '2026-02-02'})`;
    }
    return id;
  }
}

export async function startTestApp() {
  const app: NestFastifyApplication = await createApp(false);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const sql = postgres(process.env.DATABASE_URL as string, { max: 1, onnotice: () => {} });
  let calls = 0;
  const call = async (
    method: 'GET' | 'PUT' | 'POST' | 'DELETE',
    url: string,
    as?: { userId: string; role: RoleName },
    body?: object,
  ) => {
    const token =
      as &&
      (await app
        .get(AccessTokenService)
        .sign({ userId: as.userId, ...claimsOf(as.role), language: 'fr' }));
    return app.inject({
      method,
      url: `/api/v2/${url}`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      ...(body && { payload: body }),
      // A new address per call keeps the rate limiter out of the way.
      remoteAddress: `10.20.${Math.floor(++calls / 250)}.${calls % 250}`,
    });
  };
  return {
    app,
    sql,
    call,
    get: (url: string) => call('GET', url),
    fixtures: new Fixtures(sql),
    stop: async () => {
      await sql.end();
      await app.close();
    },
  };
}
