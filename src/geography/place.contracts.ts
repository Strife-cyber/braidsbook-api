import { z } from 'zod';

// A place the app picked from search; the API never geocodes text.
export const placeInputSchema = z.object({
  label: z.string().trim().min(1).max(300),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  countryCode: z
    .string()
    .length(2)
    .transform((value) => value.toUpperCase()),
  googlePlaceId: z.string().trim().min(1).max(300).optional(),
});
export type PlaceInput = z.infer<typeof placeInputSchema>;
