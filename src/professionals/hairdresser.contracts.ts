import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../common/money/money.js';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { bookingMode, serviceMode, weekday } from '../db/schema/index.js';
import {
  canSortByDistance,
  hasWholePoint,
  nearFields,
  placeSchema,
} from '../geography/place.contracts.js';

export const HAIRDRESSER_SORTS = [
  'recommended',
  'distance',
  'rating',
  'popular',
  'newest',
] as const;

export const listHairdressersSchema = paginationQuerySchema
  .extend({
    ...nearFields,
    search: z.string().trim().max(100).optional(),
    hairstyleId: z.uuid().optional(),
    // Where the client wants to be served; a hairdresser who does both always matches.
    mode: z.enum(bookingMode.enumValues).optional(),
    minRating: z.coerce.number().min(1).max(5).optional(),
    availableOn: z.iso.date().optional(),
    salonId: z.uuid().optional(),
    includeSalonStaff: z.stringbool().default(false),
    sort: z.enum(HAIRDRESSER_SORTS).default('recommended'),
  })
  .refine(hasWholePoint, { path: ['longitude'], message: 'latitude and longitude go together' })
  .refine(canSortByDistance, { path: ['sort'], message: 'distance needs a point' });

export const ratingSchema = z.object({
  average: z.number().nullable(),
  count: z.number().int(),
});

export const offeredServiceSchema = z.object({
  id: z.uuid(),
  hairstyleId: z.uuid(),
  name: z.string(),
  price: moneySchema,
  durationMinutes: z.number().int(),
  images: z.array(z.string()),
});

export const openingHourSchema = z.object({
  weekday: z.enum(weekday.enumValues),
  startTime: z.string(),
  endTime: z.string(),
});

export const hairdresserSummarySchema = z.object({
  id: z.uuid(),
  firstName: z.string(),
  lastName: z.string(),
  avatarUrl: z.string().nullable(),
  serviceMode: z.enum(serviceMode.enumValues),
  travelFee: moneySchema,
  place: placeSchema,
  distanceKm: z.number().nullable(),
  rating: ratingSchema,
  completedReservations: z.number().int(),
  joinedAt: z.iso.datetime(),
  salon: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  serviceCount: z.number().int(),
  services: z.array(offeredServiceSchema),
});

export const hairdresserProfileSchema = hairdresserSummarySchema
  .omit({ distanceKm: true, serviceCount: true })
  .extend({
    bio: z.string(),
    language: z.enum(['fr', 'en']),
    bookable: z.boolean(),
    weeklyHours: z.array(openingHourSchema),
  });

export const offeredServiceDetailSchema = offeredServiceSchema.extend({
  description: z.string(),
  hairdresserId: z.uuid(),
});

export class ListHairdressersDto extends createZodDto(listHairdressersSchema) {}
export class HairdresserPageDto extends createZodDto(pageSchema(hairdresserSummarySchema)) {}
export class HairdresserProfileDto extends createZodDto(hairdresserProfileSchema) {}
export class OfferedServiceDetailDto extends createZodDto(offeredServiceDetailSchema) {}
export class HairdresserParamsDto extends createZodDto(z.object({ hairdresserId: z.uuid() })) {}
export class HairdresserServiceParamsDto extends createZodDto(
  z.object({ hairdresserId: z.uuid(), serviceId: z.uuid() }),
) {}

export type OfferedService = z.infer<typeof offeredServiceSchema>;
export type OpeningHour = z.infer<typeof openingHourSchema>;
