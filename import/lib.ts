import { randomBytes } from 'node:crypto';
import type mysql from 'mysql2/promise';
import type postgres from 'postgres';

export type Tx = postgres.TransactionSql;
export type Source = mysql.Connection;

/** UUIDv7 built from a date, so imported rows sort by their original creation time. */
export function uuid7At(at: Date | null | undefined): string {
  const ms = BigInt((at && !Number.isNaN(at.getTime()) ? at : new Date()).getTime());
  const b = randomBytes(16);
  b[0] = Number((ms >> 40n) & 0xffn);
  b[1] = Number((ms >> 32n) & 0xffn);
  b[2] = Number((ms >> 24n) & 0xffn);
  b[3] = Number((ms >> 16n) & 0xffn);
  b[4] = Number((ms >> 8n) & 0xffn);
  b[5] = Number(ms & 0xffn);
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x70;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Old integer (or string) ids to new uuids, per entity. */
export class IdMap {
  private readonly maps = new Map<string, Map<string, string>>();

  make(entity: string, oldId: string | number, at?: Date | null): string {
    const id = uuid7At(at);
    this.set(entity, oldId, id);
    return id;
  }

  set(entity: string, oldId: string | number, id: string) {
    let m = this.maps.get(entity);
    if (!m) {
      m = new Map();
      this.maps.set(entity, m);
    }
    m.set(String(oldId), id);
  }

  find(entity: string, oldId: string | number | null | undefined): string | undefined {
    if (oldId === null || oldId === undefined) return undefined;
    return this.maps.get(entity)?.get(String(oldId));
  }

  get(entity: string, oldId: string | number): string {
    const id = this.find(entity, oldId);
    if (!id) throw new Error(`No new id for ${entity} ${oldId}`);
    return id;
  }
}

/** What happened to every old table and new table, printed at the end. */
export class Report {
  readonly sources = new Map<
    string,
    { read: number; kept: number; dropped: Map<string, number> }
  >();
  readonly targets = new Map<string, number>();

  read(table: string, n: number) {
    const s = this.source(table);
    s.read += n;
  }
  keep(table: string, n = 1) {
    this.source(table).kept += n;
  }
  drop(table: string, reason: string, n = 1) {
    const s = this.source(table);
    s.dropped.set(reason, (s.dropped.get(reason) ?? 0) + n);
  }
  readonly guesses = new Map<string, number>();
  guess(what: string) {
    this.guesses.set(what, (this.guesses.get(what) ?? 0) + 1);
  }
  inserted(table: string, n: number) {
    this.targets.set(table, (this.targets.get(table) ?? 0) + n);
  }
  private source(table: string) {
    let s = this.sources.get(table);
    if (!s) {
      s = { read: 0, kept: 0, dropped: new Map() };
      this.sources.set(table, s);
    }
    return s;
  }

  print() {
    console.log('\nOLD TABLE                          read   kept  dropped (reason)');
    for (const [t, s] of [...this.sources].sort()) {
      const dropped = [...s.dropped].map(([r, n]) => `${n} ${r}`).join('; ');
      console.log(
        `${t.padEnd(32)} ${String(s.read).padStart(6)} ${String(s.kept).padStart(6)}  ${dropped}`,
      );
    }
    if (this.guesses.size) {
      console.log('\nGUESSES AND GAPS (to check)');
      for (const [w, n] of this.guesses) console.log(`${String(n).padStart(6)}  ${w}`);
    }
    console.log('\nNEW TABLE                          rows');
    for (const [t, n] of [...this.targets].sort())
      console.log(`${t.padEnd(32)} ${String(n).padStart(6)}`);
  }
}

export interface Ctx {
  files: import('./shared.js').FileFactory;
  my: Source;
  ids: IdMap;
  report: Report;
  /** Rows to insert, per new table. The runner inserts them in foreign key order. */
  batch: Map<string, Record<string, unknown>[]>;
}

/** Queues rows for a new table. */
export function add(
  ctx: Ctx,
  table: string,
  rows: Record<string, unknown> | Record<string, unknown>[],
) {
  const list = ctx.batch.get(table) ?? [];
  list.push(...(Array.isArray(rows) ? rows : [rows]));
  ctx.batch.set(table, list);
}

/** Reads a whole old table. */
export async function readAll<T = Record<string, unknown>>(
  ctx: Ctx,
  sql: string,
  table: string,
): Promise<T[]> {
  const [rows] = await ctx.my.query(sql);
  ctx.report.read(table, (rows as unknown[]).length);
  return rows as T[];
}

export const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());
export const orNull = (v: unknown): string | null => {
  const t = text(v);
  return t === '' ? null : t;
};
export const asDate = (v: unknown): Date | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
};
