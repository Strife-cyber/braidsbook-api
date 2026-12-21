import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { type Env, loadEnv } from '../config/env.js';
import * as schema from './schema/index.js';

export const ENV = Symbol('ENV');
export const SQL = Symbol('SQL');
export const DB = Symbol('DB');

export type Db = PostgresJsDatabase<typeof schema>;

@Global()
@Module({
  providers: [
    { provide: ENV, useFactory: (): Env => loadEnv() },
    {
      provide: SQL,
      inject: [ENV],
      useFactory: (env: Env) => postgres(env.DATABASE_URL, { max: 10 }),
    },
    {
      provide: DB,
      inject: [SQL],
      useFactory: (sql: postgres.Sql): Db => drizzle(sql, { schema }),
    },
  ],
  exports: [ENV, SQL, DB],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(SQL) private readonly sql: postgres.Sql) {}

  async onApplicationShutdown() {
    await this.sql.end({ timeout: 5 });
  }
}
