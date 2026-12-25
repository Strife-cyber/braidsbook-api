import tzLookup from 'tz-lookup';
import { add, type Ctx, uuid7At } from './lib.js';

export const CURRENCY: Record<string, string> = { CM: 'XAF', CA: 'CAD', FR: 'EUR', US: 'USD' };
export const COUNTRIES = Object.keys(CURRENCY);

/** The timezones of each supported country. Guam belongs to the United States. */
const ZONES = COUNTRIES.map((country) => {
  const regions = country === 'US' ? ['US', 'GU'] : [country];
  const zones = regions.flatMap((region) => {
    // Node 24 has getTimeZones(), Node 22 (CI) the older timeZones; TypeScript knows neither yet.
    const locale = new Intl.Locale(`und-${region}`) as Intl.Locale & {
      getTimeZones?: () => string[];
      timeZones?: string[];
    };
    return locale.getTimeZones?.() ?? locale.timeZones ?? [];
  });
  return { country, zones: new Set(zones) };
});

/** Whole units in the old data to minor units: XAF has no decimals, CAD and EUR have two. */
export function toMinor(amount: unknown, country: string): number {
  const n = Number(amount ?? 0);
  return Math.round(n * (CURRENCY[country] === 'XAF' ? 1 : 100));
}

export function countryFromTimezone(tz: string | null | undefined): string | null {
  return ZONES.find((z) => z.zones.has(tz ?? ''))?.country ?? null;
}

/** Country from an international phone prefix: +237 Cameroon, +33 France, +1 Canada. */
export function countryFromPhone(phone: string | null | undefined): string | null {
  const p = (phone ?? '').replace(/[\s().-]/g, '');
  if (/^(\+|00)237/.test(p)) return 'CM';
  if (/^(\+|00)33/.test(p)) return 'FR';
  if (/^(\+|00)?1\d{10}$/.test(p) || /^\+1/.test(p)) return 'CA';
  return null;
}

export function timezoneAt(lat: number, lng: number): string {
  return tzLookup(lat, lng);
}

/** Country from a pinned position, through its timezone, as the API does for new places. */
export function countryFromPoint(
  lat: number | null | undefined,
  lng: number | null | undefined,
): string | null {
  if (lat == null || lng == null) return null;
  return countryFromTimezone(timezoneAt(Number(lat), Number(lng)));
}

/** Last resort for users with no country: read it from the address text. */
export function countryFromAddress(address: string | null | undefined): string | null {
  const a = (address ?? '').toLowerCase();
  if (/cameroo|cameroun|douala|yaound|bonab|makep|yassa|kribi/.test(a)) return 'CM';
  if (/canada|, qc|, on\b|montr|ottawa|qu[ée]bec|laval|gatineau|longueuil/.test(a)) return 'CA';
  if (/france|paris|marseille|toulouse|pontoise|plaisir/.test(a)) return 'FR';
  return null;
}

const MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  pdf: 'application/pdf',
};

/**
 * One files row per distinct old url. The url itself is kept as the storage key: the pictures
 * stay where they are until a separate job copies them into the new bucket.
 */
export class FileFactory {
  private readonly byUrl = new Map<string, string>();
  readonly rows: { id: string; storage_key: string; mime_type: string; uploaded_at: Date }[] = [];

  idFor(url: string | null | undefined, at?: Date | null): string | null {
    const u = (url ?? '').trim();
    if (!u) return null;
    const known = this.byUrl.get(u);
    if (known) return known;
    const id = uuid7At(at);
    const ext = u.split('?')[0]?.split('.').pop()?.toLowerCase() ?? '';
    this.byUrl.set(u, id);
    this.rows.push({
      id,
      storage_key: u,
      mime_type: MIME[ext] ?? 'application/octet-stream',
      uploaded_at: at ?? new Date(),
    });
    return id;
  }
}

/** Queues a place pinned by latitude and longitude and returns its id. */
export function addPlace(
  ctx: Ctx,
  p: { label: string; lat: number; lng: number; country: string; timezone: string },
): string {
  const id = uuid7At(new Date());
  add(ctx, 'places', {
    id,
    label: p.label,
    lat: p.lat,
    lng: p.lng,
    country_code: p.country,
    timezone: p.timezone,
  });
  return id;
}

/** Whole units to minor units when the old row names its own currency. */
export function toMinorIn(amount: unknown, currency: string): number {
  return Math.round(Number(amount ?? 0) * (currency === 'XAF' ? 1 : 100));
}

/** Old Client and Coiffeur ids to new user ids: the old tables point at either. */
export async function loadPeople(ctx: Ctx) {
  for (const [entity, table] of [
    ['client', 'Client'],
    ['pro', 'Coiffeur'],
  ] as const) {
    const [rows] = await ctx.my.query(`SELECT id, id_utlr FROM ${table}`);
    for (const r of rows as { id: number; id_utlr: number }[]) {
      const userId = ctx.ids.find('user', r.id_utlr);
      if (userId) ctx.ids.set(entity, r.id, userId);
    }
  }
}
