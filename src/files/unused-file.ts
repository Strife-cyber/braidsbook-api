import { and, eq, is, notExists, sql } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import type { Db } from '../db/db.module.js';
import * as schema from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';

// Read from the schema, so a table added later that points at files is never forgotten.
export const fileReferences = Object.values<unknown>(schema)
  .filter((value): value is PgTable => is(value, PgTable))
  .flatMap((table) =>
    getTableConfig(table).foreignKeys.map((key) => ({ table, ...key.reference() })),
  )
  .filter(({ foreignTable }) => foreignTable === schema.files)
  .flatMap(({ table, columns }) => columns.map((column) => ({ table, column })));

export const isUnused = (db: Db | Tx) =>
  and(
    ...fileReferences.map(({ table, column }) =>
      notExists(db.select({ one: sql`1` }).from(table).where(eq(column, schema.files.id))),
    ),
  );
