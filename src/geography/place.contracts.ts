import { z } from 'zod';

// A place the app picked from search; the API never geocodes text.
export const placeInputSchema = z
  .object({
    label: z.string().trim().min(1).max(300),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    countryCode: z
      .string()
      .length(2)
      .transform((value) => value.toUpperCase()),
    googlePlaceId: z.string().trim().min(1).max(300).optional(),
  })
  .meta({ id: 'PlaceInputDto' });
export type PlaceInput = z.infer<typeof placeInputSchema>;

export const placeSchema = z
  .object({
    id: z.uuid(),
    label: z.string(),
    latitude: z.number(),
    longitude: z.number(),
    timezone: z.string(),
    countryCode: z.string(),
  })
  .meta({ id: 'PlaceDto' });

const queryNumber = (min: number, max: number) => z.coerce.number().min(min).max(max);

// Query fields of every list that can be searched around a point.
export const nearFields = {
  latitude: queryNumber(-90, 90).optional(),
  longitude: queryNumber(-180, 180).optional(),
  radiusKm: queryNumber(0.1, 500).default(20),
  countryCode: z
    .string()
    .length(2)
    .transform((value) => value.toUpperCase())
    .optional(),
};

type NearQuery = { latitude?: number | undefined; longitude?: number | undefined; sort?: string };

export const hasWholePoint = (query: NearQuery) =>
  (query.latitude === undefined) === (query.longitude === undefined);
export const canSortByDistance = (query: NearQuery) =>
  query.sort !== 'distance' || query.latitude !== undefined;
