import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { openingHourSchema } from '../availability/hours.contracts.js';
import { moneySchema } from '../common/money/money.js';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { personSchema, ratingSchema } from '../common/shared.contracts.js';
import {
  canSortByDistance,
  hasWholePoint,
  nearFields,
  placeSchema,
} from '../geography/place.contracts.js';
import { offeredServiceSchema } from './hairdresser.contracts.js';

export const listSalonsSchema = paginationQuerySchema
  .extend({
    ...nearFields,
    search: z.string().trim().max(100).optional(),
    hairstyleId: z.uuid().optional(),
    minRating: z.coerce.number().min(1).max(5).optional(),
    sort: z
      .enum(['recommended', 'rating', 'distance', 'newest', 'name'])
      .meta({ id: 'SalonSort' })
      .default('rating'),
  })
  .refine(hasWholePoint, { path: ['longitude'], message: 'latitude and longitude go together' })
  .refine(canSortByDistance, { path: ['sort'], message: 'distance needs a point' });

export const salonSummarySchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    logoUrl: z.string().nullable(),
    coverUrl: z.string().nullable(),
    place: placeSchema,
    distanceKm: z.number().nullable(),
    // The plan of the owner.
    hasPaidPlan: z.boolean(),
    rating: ratingSchema,
    serviceCount: z.number().int(),
    services: z.array(offeredServiceSchema),
  })
  .meta({ id: 'SalonDto' });

export const salonServiceSchema = offeredServiceSchema
  .extend({
    description: z.string(),
    // Each hairdresser has their own price and duration for the service.
    hairdressers: z.array(
      personSchema
        .extend({ price: moneySchema, durationMinutes: z.number().int() })
        .meta({ id: 'ServiceHairdresserDto' }),
    ),
  })
  .meta({ id: 'SalonServiceDto' });

export const salonProfileSchema = salonSummarySchema
  .omit({ distanceKm: true, hasPaidPlan: true, serviceCount: true })
  .extend({
    description: z.string(),
    phone: z.string(),
    email: z.string(),
    openingHours: z.array(openingHourSchema),
    hairdressers: z.array(
      personSchema
        .extend({ rating: ratingSchema, specialties: z.array(z.string()) })
        .meta({ id: 'SalonHairdresserDto' }),
    ),
    services: z.array(salonServiceSchema),
  });

export class ListSalonsDto extends createZodDto(listSalonsSchema) {}
export class SalonPageDto extends createZodDto(pageSchema(salonSummarySchema)) {}
export class SalonProfileDto extends createZodDto(salonProfileSchema) {}
export class SalonServiceListDto extends createZodDto(z.array(salonServiceSchema)) {}
export class SalonParamsDto extends createZodDto(z.object({ salonId: z.uuid() })) {}

export type SalonServiceItem = z.infer<typeof salonServiceSchema>;
export type SalonHairdresser = z.infer<typeof salonProfileSchema>['hairdressers'][number];
