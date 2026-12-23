import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const MAX_DAYS = 92;

// Dates in the timezone of the place, both included.
export const fromTo = { from: z.iso.date(), to: z.iso.date() };
type Range = { from: string; to: string };
export const isOrdered = (query: Range) => query.from <= query.to;
export const ordered = { path: ['to'], message: 'to is before from' };
export const isWithin = (days: number) => (query: Range) =>
  Date.parse(query.to) - Date.parse(query.from) < days * 86_400_000;
export const within = (days: number) => ({ path: ['to'], message: `at most ${days} days` });

const rangeFields = z.object({ hairstyleId: z.uuid(), ...fromTo });

export const availabilityQuerySchema = rangeFields
  .refine(isOrdered, ordered)
  .refine(isWithin(MAX_DAYS), within(MAX_DAYS));
export const salonAvailabilityQuerySchema = rangeFields
  .extend({ hairdresserId: z.uuid().optional() })
  .refine(isOrdered, ordered)
  .refine(isWithin(MAX_DAYS), within(MAX_DAYS));

// Days with no free time are left out.
export const availabilitySchema = z.object({
  timezone: z.string(),
  durationMinutes: z.number().int(),
  days: z.array(
    z
      .object({ date: z.iso.date(), times: z.array(z.iso.datetime()) })
      .meta({ id: 'AvailableDayDto' }),
  ),
});

export const salonAvailabilitySchema = z.object({
  timezone: z.string(),
  days: z.array(
    z
      .object({
        date: z.iso.date(),
        times: z.array(
          z
            .object({ startsAt: z.iso.datetime(), hairdresserIds: z.array(z.uuid()) })
            .meta({ id: 'AvailableTimeDto' }),
        ),
      })
      .meta({ id: 'SalonAvailableDayDto' }),
  ),
});

export class AvailabilityQueryDto extends createZodDto(availabilityQuerySchema) {}
export class SalonAvailabilityQueryDto extends createZodDto(salonAvailabilityQuerySchema) {}
export class AvailabilityDto extends createZodDto(availabilitySchema) {}
export class SalonAvailabilityDto extends createZodDto(salonAvailabilitySchema) {}
