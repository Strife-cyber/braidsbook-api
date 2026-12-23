import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { personSchema } from '../common/shared.contracts.js';
import { fromTo, isOrdered, isWithin, ordered, within } from './availability.contracts.js';
import { timeRangeSchema } from './hours.contracts.js';

const MAX_DAYS = 31;

// Times are on the wall clock of `timezone`.
export const rosterSchema = z.object({
  timezone: z.string(),
  hairdressers: z.array(personSchema),
  days: z.array(
    z
      .object({
        date: z.iso.date(),
        entries: z.array(
          z
            .object({
              hairdresserId: z.uuid(),
              isAway: z.boolean(),
              shifts: z.array(timeRangeSchema),
              workingMinutes: z.number().int(),
              bookings: z.number().int(),
              bookedMinutes: z.number().int(),
            })
            .meta({ id: 'RosterEntryDto' }),
        ),
      })
      .meta({ id: 'RosterDayDto' }),
  ),
});

export class RosterDto extends createZodDto(rosterSchema) {}
export class RosterQueryDto extends createZodDto(
  z.object(fromTo).refine(isOrdered, ordered).refine(isWithin(MAX_DAYS), within(MAX_DAYS)),
) {}
