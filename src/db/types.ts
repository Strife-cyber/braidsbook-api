import { customType } from 'drizzle-orm/pg-core';

/** Case-insensitive text (extension citext). */
export const citext = customType<{ data: string }>({
  dataType: () => 'citext',
});

/**
 * geography(Point, 4326). Read and written as text; use PostGIS functions in queries,
 * e.g. ST_Distance(location, ST_MakePoint(lng, lat)::geography) or ST_AsGeoJSON(location).
 */
export const geographyPoint = customType<{ data: string }>({
  dataType: () => 'geography(Point,4326)',
});
