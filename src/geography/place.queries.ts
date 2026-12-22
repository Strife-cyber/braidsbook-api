import { eq, type SQL, sql } from 'drizzle-orm';
import { places } from '../db/schema/index.js';

export const placeColumns = {
  id: places.id,
  label: places.label,
  latitude: sql<number>`ST_Y(${places.location}::geometry)`,
  longitude: sql<number>`ST_X(${places.location}::geometry)`,
  timezone: places.timezone,
  countryCode: places.countryCode,
};

type Near = {
  latitude?: number | undefined;
  longitude?: number | undefined;
  radiusKm: number;
  countryCode?: string | undefined;
};

function pointOf(near: Near): SQL | undefined {
  if (near.latitude === undefined || near.longitude === undefined) return undefined;
  return sql`ST_SetSRID(ST_MakePoint(${near.longitude}, ${near.latitude}), 4326)::geography`;
}

// Null when the search has no point.
export function distanceKm(near?: Near): SQL<number | null> {
  const point = near && pointOf(near);
  if (!point) return sql<null>`NULL::float8`;
  return sql<number>`round((ST_Distance(${places.location}, ${point}) / 1000)::numeric, 1)::float8`;
}

export function placeFilters(near: Near): (SQL | undefined)[] {
  const point = pointOf(near);
  return [
    point ? sql`ST_DWithin(${places.location}, ${point}, ${near.radiusKm * 1000})` : undefined,
    near.countryCode ? eq(places.countryCode, near.countryCode) : undefined,
  ];
}
