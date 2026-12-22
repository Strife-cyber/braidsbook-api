import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';

let container: StartedPostgreSqlContainer;
let redis: StartedTestContainer;

// One PostGIS and one Redis container for the whole run, the database migrated with the files in drizzle/.
export async function setup() {
  [container, redis] = await Promise.all([
    new PostgreSqlContainer('postgis/postgis:17-3.5').start(),
    new GenericContainer('redis:7-alpine').withExposedPorts(6379).start(),
  ]);
  process.env.REDIS_URL = `redis://${redis.getHost()}:${redis.getMappedPort(6379)}`;
  process.env.DATABASE_URL = container.getConnectionUri();
  process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-123';
  const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
  try {
    await migrate(drizzle(sql), { migrationsFolder: './drizzle' });
  } finally {
    await sql.end();
  }
}

export async function teardown() {
  await Promise.all([container?.stop(), redis?.stop()]);
}
