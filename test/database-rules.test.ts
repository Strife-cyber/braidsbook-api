import postgres from 'postgres';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

// The rules the database enforces on its own (db/extras.sql). Each test runs in a transaction
// that is rolled back, so tests do not see each other's rows.
let sql: postgres.Sql;

beforeAll(() => {
  sql = postgres(process.env.DATABASE_URL as string, { max: 1, onnotice: () => {} });
});
afterAll(async () => {
  await sql.end();
});

class Rollback extends Error {}

async function inTransaction(fn: (tx: postgres.TransactionSql) => Promise<void>) {
  await sql
    .begin(async (tx) => {
      await fn(tx);
      throw new Rollback();
    })
    .catch((e) => {
      if (!(e instanceof Rollback)) throw e;
    });
}

async function seed(tx: postgres.TransactionSql) {
  const ids = {
    client: uuidv7(),
    hairdresser: uuidv7(),
    place: uuidv7(),
    calendar: uuidv7(),
    hairstyle: uuidv7(),
  };
  await tx`INSERT INTO roles (id, name) VALUES (1, 'client'), (2, 'hairdresser') ON CONFLICT DO NOTHING`;
  await tx`INSERT INTO countries (code, dial_code, currency_code) VALUES ('CM', '+237', 'XAF') ON CONFLICT DO NOTHING`;
  await tx`INSERT INTO places (id, google_place_id, label, location, country_code, timezone)
    VALUES (${ids.place}, ${uuidv7()}, 'Douala', ST_GeogFromText('POINT(9.7 4.05)'), 'CM', 'Africa/Douala')`;
  await tx`INSERT INTO users (id, email, role_id) VALUES
    (${ids.client}, ${`${ids.client}@test.dev`}, 1), (${ids.hairdresser}, ${`${ids.hairdresser}@test.dev`}, 2)`;
  await tx`INSERT INTO calendars (id) VALUES (${ids.calendar})`;
  await tx`INSERT INTO hairdressers (user_id, service_mode, travel_fee, bio, place_id, calendar_id)
    VALUES (${ids.hairdresser}, 'both', 0, '', ${ids.place}, ${ids.calendar})`;
  await tx`INSERT INTO hairstyles (id, created_by, is_official, name, description, type)
    VALUES (${ids.hairstyle}, ${ids.hairdresser}, false, 'Box braids', '', 'braided')`;
  return ids;
}

const book = (
  tx: postgres.TransactionSql,
  ids: Awaited<ReturnType<typeof seed>>,
  startsAt: string,
  minutes: number,
) => {
  const id = uuidv7();
  return tx`INSERT INTO reservations (id, client_id, hairdresser_id, hairstyle_id, starts_at, duration_minutes, price, mode, place_id)
    VALUES (${id}, ${ids.client}, ${ids.hairdresser}, ${ids.hairstyle}, ${startsAt}, ${minutes}, 5000, 'pro_place', ${ids.place})
    RETURNING id`;
};

const failsWith = async (code: string, fn: () => PromiseLike<unknown>) =>
  expect(Promise.resolve(fn())).rejects.toMatchObject({ code });

describe('bookings', () => {
  test('two live bookings of one hairdresser cannot overlap', () =>
    inTransaction(async (tx) => {
      const ids = await seed(tx);
      await book(tx, ids, '2027-01-10T10:00:00Z', 120);
      await tx`SAVEPOINT s`;
      await failsWith('23P01', () => book(tx, ids, '2027-01-10T11:00:00Z', 60));
    }));

  test('a booking can start exactly when the previous one ends', () =>
    inTransaction(async (tx) => {
      const ids = await seed(tx);
      await book(tx, ids, '2027-01-10T10:00:00Z', 120);
      await expect(book(tx, ids, '2027-01-10T12:00:00Z', 60)).resolves.toHaveLength(1);
    }));

  test('a cancelled booking frees its slot', () =>
    inTransaction(async (tx) => {
      const ids = await seed(tx);
      const [first] = await book(tx, ids, '2027-01-10T10:00:00Z', 120);
      await tx`UPDATE reservations SET status = 'cancelled' WHERE id = ${first?.id}`;
      await expect(book(tx, ids, '2027-01-10T10:30:00Z', 60)).resolves.toHaveLength(1);
    }));

  test('a hairdresser with bookings cannot be deleted', () =>
    inTransaction(async (tx) => {
      const ids = await seed(tx);
      await book(tx, ids, '2027-01-10T10:00:00Z', 60);
      await failsWith(
        '23503',
        () => tx`DELETE FROM hairdressers WHERE user_id = ${ids.hairdresser}`,
      );
    }));
});

describe('reviews', () => {
  test('a rating is 1 to 5, once per booking', () =>
    inTransaction(async (tx) => {
      const ids = await seed(tx);
      const [booking] = await book(tx, ids, '2027-01-10T10:00:00Z', 60);
      await tx`SAVEPOINT a`;
      await failsWith(
        '23514',
        () => tx`INSERT INTO reviews (reservation_id, rating) VALUES (${booking?.id}, 6)`,
      );
      await tx`ROLLBACK TO SAVEPOINT a`;
      await tx`INSERT INTO reviews (reservation_id, rating) VALUES (${booking?.id}, 5)`;
      await tx`SAVEPOINT b`;
      await failsWith(
        '23505',
        () => tx`INSERT INTO reviews (reservation_id, rating) VALUES (${booking?.id}, 4)`,
      );
    }));
});

describe('subscriptions', () => {
  test('a user has at most one live subscription', () =>
    inTransaction(async (tx) => {
      const ids = await seed(tx);
      const plan = uuidv7();
      await tx`INSERT INTO plans (id, code, price, currency) VALUES (${plan}, ${`team-${plan}`}, 4959, 'CAD')`;
      await tx`INSERT INTO billing_customers (user_id, stripe_customer_id) VALUES (${ids.hairdresser}, ${`cus_${plan}`})`;
      const insert = (status: string) => tx`INSERT INTO subscriptions
        (id, user_id, plan_id, stripe_subscription_id, status, current_period_start, current_period_end)
        VALUES (${uuidv7()}, ${ids.hairdresser}, ${plan}, ${`sub_${uuidv7()}`}, ${status}, now(), now() + interval '30 days')`;
      await insert('active');
      await tx`SAVEPOINT s`;
      await failsWith('23505', () => insert('trialing'));
      await tx`ROLLBACK TO SAVEPOINT s`;
      await insert('canceled');
    }));
});

describe('opening hours', () => {
  test('hours must end after they start', () =>
    inTransaction(async (tx) => {
      const ids = await seed(tx);
      await failsWith(
        '23514',
        () => tx`INSERT INTO calendar_weekly_hours (calendar_id, weekday, start_time, end_time)
        VALUES (${ids.calendar}, 'monday', '17:00', '09:00')`,
      );
    }));
});

test('a search around a point can use the index on places', async () => {
  await inTransaction(async (tx) => {
    // The planner reads a small table whole; what matters is that it could use the index.
    await tx`SET LOCAL enable_seqscan = off`;
    const plan = await tx`EXPLAIN SELECT id FROM places
      WHERE ST_DWithin(location, ST_SetSRID(ST_MakePoint(9.7, 4.05), 4326)::geography, 20000)`;
    expect(JSON.stringify(plan)).toContain('places_location_idx');
  });
});
