import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { getTableName, is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { expect, test } from 'vitest';
import * as schema from '../src/db/schema/index.js';

// TypeScript cannot check a name typed inside a SQL string: after a rename it would only fail when
// the query runs. `FROM ${reviews}` and `${reviews.rating}` are checked by the build.
test('no table name is typed by hand in SQL', () => {
  const tables = Object.values(schema).flatMap((value) =>
    is(value, PgTable) ? [getTableName(value)] : [],
  );
  expect(tables.length).toBeGreaterThan(60);
  const byHand = new RegExp(`\\b(from|join|into|update|table)\\s+"?(${tables.join('|')})\\b`, 'i');
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(
    (file) => file.endsWith('.ts') && !file.startsWith(join('db', 'schema')),
  );
  const found = files.flatMap((file) =>
    [...readFileSync(join('src', file), 'utf8').matchAll(/sql(?:<[^`]*?>)?`[^`]*`/g)]
      .filter(([text]) => byHand.test(text))
      .map(([text]) => `${file}: ${text}`),
  );
  expect(found).toEqual([]);
});

test('every change to the schema has its migration', async () => {
  const snapshots = readdirSync('drizzle/meta').filter((name) => name.endsWith('_snapshot.json'));
  const latest = snapshots.toSorted().at(-1);
  const saved = JSON.parse(readFileSync(`drizzle/meta/${latest}`, 'utf8'));
  const missing = await generateMigration(saved, generateDrizzleJson(schema, saved.id));
  expect(missing, 'run pnpm db:generate').toEqual([]);
});
