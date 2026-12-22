import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { GenericContainer, type StartedTestContainer, Wait } from 'testcontainers';

let container: StartedPostgreSqlContainer;
let redis: StartedTestContainer;
let storage: StartedTestContainer;

// One PostGIS, one Redis and one S3 storage container for the whole run, the database migrated with the files in drizzle/.
export async function setup() {
  [container, redis, storage] = await Promise.all([
    new PostgreSqlContainer('postgis/postgis:17-3.5').start(),
    new GenericContainer('redis:7-alpine').withExposedPorts(6379).start(),
    new GenericContainer('dxflrs/garage:v2.3.0')
      .withCommand(['/garage', 'server', '--single-node', '--default-bucket'])
      .withEnvironment({
        GARAGE_DEFAULT_ACCESS_KEY: 'GK000000000000000000000001',
        GARAGE_DEFAULT_SECRET_KEY: '1'.padStart(64, '0'),
        GARAGE_DEFAULT_BUCKET: 'braidsbook',
      })
      .withCopyFilesToContainer([{ source: './dev/garage.toml', target: '/etc/garage.toml' }])
      .withExposedPorts(3900)
      .withWaitStrategy(Wait.forLogMessage(/S3 API server listening/))
      .start(),
  ]);
  process.env.REDIS_URL = `redis://${redis.getHost()}:${redis.getMappedPort(6379)}`;
  for (const command of [
    ['create', 'braidsbook-private'],
    ['allow', '--read', '--write', 'braidsbook-private', '--key', 'GK000000000000000000000001'],
  ]) {
    const { exitCode, output } = await storage.exec(['/garage', 'bucket', ...command]);
    if (exitCode !== 0) throw new Error(`The private bucket is not ready: ${output}`);
  }
  process.env.STORAGE_ENDPOINT = `http://${storage.getHost()}:${storage.getMappedPort(3900)}`;
  process.env.FILES_PUBLIC_URL = 'http://localhost:9000/braidsbook';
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
  await Promise.all([container?.stop(), redis?.stop(), storage?.stop()]);
}
