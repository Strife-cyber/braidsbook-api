import 'reflect-metadata';
import mysql from 'mysql2/promise';
import postgres from 'postgres';
import { type Ctx, IdMap, Report } from './lib.js';
import { importAdmins, importIdentity } from './modules/01-identity.js';
import { importProfessionals } from './modules/02-professionals.js';
import { importCatalogue } from './modules/03-catalogue.js';
import { importAvailability } from './modules/04-availability.js';
import { importBooking } from './modules/05-booking.js';
import { importFeedback } from './modules/06-reviews.js';
import { importMarketing } from './modules/07-marketing.js';
import { importMessaging } from './modules/08-messaging.js';
import { importNotifications } from './modules/09-notifications.js';
import { importPlans } from './modules/10-plans.js';
import { importShop } from './modules/11-shop.js';
import { importWebsite } from './modules/12-website.js';
import { importAdministration } from './modules/13-admin.js';
import { FileFactory, loadPeople } from './shared.js';
import { reportSkipped } from './skipped.js';

// Tables that hold lookup values from migrations: never emptied, never imported.
const KEEP = new Set([
  'schema_migrations',
  'spatial_ref_sys',
  'roles',
  'countries',
  'staff_roles',
  'product_categories',
]);

const MYSQL_URL = process.env.MYSQL_URL ?? 'mysql://root:import@localhost:33069/braidsbook_staging';
const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgres://postgres:test@localhost:54329/scaffold';
const DRY_RUN = process.argv.includes('--dry-run');

const JSON_COLUMN: Record<string, string> = { audit_log: 'details', settings: 'value' };

/** Tables in the order their foreign keys allow. */
async function insertOrder(tx: postgres.TransactionSql): Promise<string[]> {
  const tables = (
    await tx<{ t: string }[]>`SELECT table_name AS t FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
  ).map((r) => r.t);
  const deps = await tx<{ child: string; parent: string }[]>`
    SELECT c.conrelid::regclass::text AS child, c.confrelid::regclass::text AS parent
    FROM pg_constraint c WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace`;
  const remaining = new Map(tables.map((t) => [t, new Set<string>()]));
  for (const d of deps) if (d.child !== d.parent) remaining.get(d.child)?.add(d.parent);
  const order: string[] = [];
  while (remaining.size) {
    const ready = [...remaining]
      .filter(([, p]) => [...p].every((x) => !remaining.has(x)))
      .map(([t]) => t);
    if (ready.length === 0)
      throw new Error(`Foreign key cycle among: ${[...remaining.keys()].join(', ')}`);
    for (const t of ready.sort()) {
      order.push(t);
      remaining.delete(t);
    }
  }
  return order;
}

async function flush(tx: postgres.TransactionSql, ctx: Ctx) {
  ctx.batch.set('files', ctx.files.rows as never);
  for (const table of await insertOrder(tx)) {
    const rows = ctx.batch.get(table);
    if (!rows?.length) continue;
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      if (table === 'places') {
        for (const r of chunk) {
          await tx`INSERT INTO places (id, label, location, country_code, timezone)
            VALUES (${r.id as string}, ${r.label as string},
              ST_SetSRID(ST_MakePoint(${r.lng as number}, ${r.lat as number}), 4326)::geography,
              ${r.country_code as string}, ${r.timezone as string})`;
        }
      } else {
        const cols = Object.keys(chunk[0] as object);
        const json = JSON_COLUMN[table];
        const values = json
          ? chunk.map((r) => ({ ...r, [json]: tx.json(r[json] as never) }))
          : chunk;
        await tx`INSERT INTO ${tx(table)} ${tx(values as never, ...cols)}`;
      }
    }
    ctx.report.inserted(table, rows.length);
  }
}

// The local throwaway MySQL container has no TLS; allow the key exchange for loopback only.
const local = ['localhost', '127.0.0.1'].includes(new URL(MYSQL_URL).hostname);
const my = await mysql.createConnection({
  uri: MYSQL_URL,
  timezone: 'Z',
  decimalNumbers: true,
  ...(local ? { allowPublicKeyRetrieval: true } : {}),
});
const pg = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });
const report = new Report();
try {
  await pg
    .begin(async (tx) => {
      const tables = (
        await tx<{ t: string }[]>`SELECT table_name AS t FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
      )
        .map((r) => r.t)
        .filter((t) => !KEEP.has(t));
      await tx.unsafe(`TRUNCATE ${tables.join(', ')} CASCADE`);

      const ctx: Ctx = { my, ids: new IdMap(), report, files: new FileFactory(), batch: new Map() };
      await importIdentity(ctx);
      await importAdmins(ctx);
      await importProfessionals(ctx);
      await importCatalogue(ctx);
      await importAvailability(ctx);
      await importBooking(ctx);
      await loadPeople(ctx);
      await importFeedback(ctx);
      await importMarketing(ctx);
      await importMessaging(ctx);
      await importNotifications(ctx);
      await importPlans(ctx);
      await importShop(ctx);
      await importWebsite(ctx);
      await importAdministration(ctx);
      await reportSkipped(ctx);
      await flush(tx, ctx);
      if (DRY_RUN) throw new Error('DRY_RUN');
    })
    .catch((e) => {
      if (!(DRY_RUN && e instanceof Error && e.message === 'DRY_RUN')) throw e;
      console.log('(dry run: everything rolled back)');
    });
  report.print();
} finally {
  await my.end();
  await pg.end();
}
