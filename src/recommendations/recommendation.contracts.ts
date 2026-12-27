import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../common/money/money.js';
import {
  hairstyleTypeSchema,
  namedRefSchema,
  personSchema,
  ratingSchema,
} from '../common/shared.contracts.js';
import { hasWholePoint, nearFields } from '../geography/place.contracts.js';

export type HairstyleType = z.infer<typeof hairstyleTypeSchema>;

export const listRecommendationsSchema = z
  .object({
    // Without a point: around the client's home, or their whole country when they gave none.
    latitude: nearFields.latitude,
    longitude: nearFields.longitude,
    radiusKm: nearFields.radiusKm,
    limit: z.coerce.number().int().min(1).max(50).default(10),
  })
  .refine(hasWholePoint, { path: ['longitude'], message: 'latitude and longitude go together' });

// Why a hairstyle is shown; the app writes the sentence.
export const recommendationReasonSchema = z
  .enum([
    'booked_before',
    'clients_also_booked',
    'same_type',
    'popular_nearby',
    'favorite_hairdresser',
    'known_hairdresser',
    'in_price_range',
    'well_rated',
    'close',
  ])
  .meta({ id: 'RecommendationReason' });

export const recommendedOfferSchema = z
  .object({
    serviceId: z.uuid(),
    price: moneySchema,
    durationMinutes: z.number().int(),
    distanceKm: z.number().nullable(),
    hairdresser: personSchema,
    salon: namedRefSchema.nullable(),
    rating: ratingSchema,
  })
  .meta({ id: 'RecommendedOfferDto' });

export const recommendedHairstyleSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    type: hairstyleTypeSchema,
    images: z.array(z.string()),
    bookedBefore: z.boolean(),
    reasons: z.array(recommendationReasonSchema),
    // The past hairstyle behind it, for "because you booked ...".
    basedOn: namedRefSchema.nullable(),
    hairdresserCount: z.number().int(),
    bestOffer: recommendedOfferSchema,
  })
  .meta({ id: 'RecommendedHairstyleDto' });

export const recommendationListSchema = z.object({
  area: z.enum(['point', 'home', 'country']).meta({ id: 'RecommendationArea' }),
  items: z.array(recommendedHairstyleSchema),
});

export class ListRecommendationsDto extends createZodDto(listRecommendationsSchema) {}
export class RecommendationListDto extends createZodDto(recommendationListSchema) {}
