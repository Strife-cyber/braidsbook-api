import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { openingHourSchema } from '../professionals/hairdresser.contracts.js';
import { personSchema } from '../professionals/salon.contracts.js';
import { fromTo, isOrdered, isWithin, ordered, within } from './availability.contracts.js';

const MAX_DAYS = 31;

// Times are on the wall clock of `timezone`.
export const rosterSchema = z.object({
  timezone: z.string(),
  hairdressers: z.array(personSchema),
  days: z.array(
    z.object({
      date: z.iso.date(),
      entries: z.array(
        z.object({
          hairdresserId: z.uuid(),
          isAway: z.boolean(),
          shifts: z.array(openingHourSchema.omit({ weekday: true })),
          workingMinutes: z.number().int(),
          bookings: z.number().int(),
          bookedMinutes: z.number().int(),
        }),
      ),
    }),
  ),
});

export class RosterDto extends createZodDto(rosterSchema) {}
export class RosterQueryDto extends createZodDto(
  z.object(fromTo).refine(isOrdered, ordered).refine(isWithin(MAX_DAYS), within(MAX_DAYS)),
) {}
