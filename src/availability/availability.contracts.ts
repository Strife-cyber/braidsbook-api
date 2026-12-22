import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const MAX_DAYS = 92;

const rangeFields = z.object({
  hairstyleId: z.uuid(),
  // Dates in the timezone of the place, both included.
  from: z.iso.date(),
  to: z.iso.date(),
});

type Range = { from: string; to: string };
const isOrdered = (query: Range) => query.from <= query.to;
const isShort = (query: Range) =>
  Date.parse(query.to) - Date.parse(query.from) < MAX_DAYS * 86_400_000;
const ordered = { path: ['to'], message: 'to is before from' };
const short = { path: ['to'], message: `at most ${MAX_DAYS} days` };

export const availabilityQuerySchema = rangeFields
  .refine(isOrdered, ordered)
  .refine(isShort, short);
export const salonAvailabilityQuerySchema = rangeFields
  .extend({ hairdresserId: z.uuid().optional() })
  .refine(isOrdered, ordered)
  .refine(isShort, short);

// Days with no free time are left out.
export const availabilitySchema = z.object({
  timezone: z.string(),
  durationMinutes: z.number().int(),
  days: z.array(z.object({ date: z.iso.date(), times: z.array(z.iso.datetime()) })),
});

export const salonAvailabilitySchema = z.object({
  timezone: z.string(),
  days: z.array(
    z.object({
      date: z.iso.date(),
      times: z.array(z.object({ startsAt: z.iso.datetime(), hairdresserIds: z.array(z.uuid()) })),
    }),
  ),
});

export class AvailabilityQueryDto extends createZodDto(availabilityQuerySchema) {}
export class SalonAvailabilityQueryDto extends createZodDto(salonAvailabilityQuerySchema) {}
export class AvailabilityDto extends createZodDto(availabilitySchema) {}
export class SalonAvailabilityDto extends createZodDto(salonAvailabilitySchema) {}
