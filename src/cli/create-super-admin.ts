// Usage: pnpm admin:create <email> <first name> <last name> [country] [language]
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { z } from 'zod';
import { makeSuperAdmin } from '../admin/first-super-admin.js';
import { SystemClock } from '../common/clock/clock.js';
import { loadEnv } from '../config/env.js';
import * as schema from '../db/schema/index.js';

const args = z
  .tuple([
    z.email(),
    z.string().min(1),
    z.string().min(1),
    z.enum(['CM', 'CA', 'FR', 'US']).default('CA'),
    z.enum(['fr', 'en']).default('fr'),
  ])
  .safeParse([0, 1, 2, 3, 4].map((i) => process.argv[i + 2]));

if (!args.success) {
  console.error('Usage: pnpm admin:create <email> <first name> <last name> [country] [language]');
  process.exit(1);
}

const [email, firstName, lastName, countryCode, language] = args.data;
const sql = postgres(loadEnv().DATABASE_URL, { max: 1 });
try {
  const account = { email, firstName, lastName, countryCode, language };
  const db = drizzle(sql, { schema });
  const { userId, created } = await makeSuperAdmin(db, account, new SystemClock().now());
  console.log(`User ${userId} is now a super administrator.`);
  if (created) console.log('New account: set its password with "forgot password".');
} finally {
  await sql.end();
}
