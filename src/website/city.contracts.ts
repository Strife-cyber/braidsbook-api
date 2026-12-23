import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import type { Setting } from '../settings/settings.service.js';
import { slugParamsSchema } from './slug.js';

// Below it a page has too little to show, and search engines ignore it.
export const minCityHairdressers: Setting<number> = {
  key: 'city.min_hairdressers',
  value: z.number().int().min(0).max(1000),
  fallback: 5,
};

export const citySchema = z
  .object({
    slug: z.string(),
    name: z.string(),
    region: z.string(),
    countryCode: z.string(),
    // Give these to `GET /hairdressers` for the list of the page.
    latitude: z.number(),
    longitude: z.number(),
    radiusKm: z.number().int(),
    imageUrl: z.string().nullable(),
    hairdressers: z.number().int(),
  })
  .meta({ id: 'CitySummaryDto' });
// In both languages: the website prepares its pages before anyone reads them.
export const cityIntrosSchema = z
  .object({ fr: z.string(), en: z.string() })
  .meta({ id: 'CityIntrosDto' });

export class ListCitiesDto extends createZodDto(
  z.object({
    countryCode: z
      .string()
      .length(2)
      .transform((value) => value.toUpperCase())
      .optional(),
  }),
) {}
export class CitySlugDto extends createZodDto(slugParamsSchema) {}
export class CityListDto extends createZodDto(z.array(citySchema)) {}
export class CityDto extends createZodDto(citySchema.extend({ intros: cityIntrosSchema })) {}
export type City = z.infer<typeof citySchema>;
