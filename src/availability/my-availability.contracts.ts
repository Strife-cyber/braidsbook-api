import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { openingHourSchema } from '../professionals/hairdresser.contracts.js';
import { dayHoursSchema, weeklyHoursSchema } from './hours.contracts.js';

// Times are on the wall clock of `timezone`. On a given date, a day off wins over special hours,
// which replace the weekly ones. Dates already past are left out.
export const myAvailabilitySchema = z.object({
  timezone: z.string(),
  weeklyHours: z.array(openingHourSchema),
  daysOff: z.array(z.object({ date: z.iso.date(), label: z.string() })),
  specialHours: z.array(
    z.object({ date: z.iso.date(), hours: z.array(openingHourSchema.omit({ weekday: true })) }),
  ),
});

export class MyAvailabilityDto extends createZodDto(myAvailabilitySchema) {}
export class SaveWeeklyHoursDto extends createZodDto(
  z.object({ weeklyHours: weeklyHoursSchema }),
) {}
export class SaveDayOffDto extends createZodDto(
  z.object({ label: z.string().trim().max(200).default('') }),
) {}
export class SaveSpecialHoursDto extends createZodDto(z.object({ hours: dayHoursSchema })) {}
export class DateParamsDto extends createZodDto(z.object({ date: z.iso.date() })) {}
export type MyAvailability = z.infer<typeof myAvailabilitySchema>;
