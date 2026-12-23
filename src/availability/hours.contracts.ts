import { z } from 'zod';
import { weekday } from '../db/schema/index.js';

type Hours = { startTime: string; endTime: string };

export const timeRangeSchema = z
  .object({ startTime: z.string(), endTime: z.string() })
  .meta({ id: 'TimeRangeDto' });
export const openingHourSchema = timeRangeSchema
  .extend({ weekday: z.enum(weekday.enumValues).meta({ id: 'Weekday' }) })
  .meta({ id: 'OpeningHourDto' });
export type OpeningHour = z.infer<typeof openingHourSchema>;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
// What is sent has the same shape as what is read, with stricter rules.
function checkHours(hours: Hours, ctx: z.RefinementCtx): void {
  const wrong = (['startTime', 'endTime'] as const).filter((field) => !TIME.test(hours[field]));
  for (const field of wrong) {
    ctx.addIssue({ code: 'invalid_format', format: 'regex', path: [field], message: 'HH:MM' });
  }
  if (wrong.length === 0 && hours.endTime <= hours.startTime) {
    ctx.addIssue({
      code: 'custom',
      path: ['endTime'],
      message: 'endTime must be after startTime',
    });
  }
}

// HH:MM compares correctly as text.
const isApart = (list: Hours[]): boolean => {
  const sorted = list.toSorted((a, b) => a.startTime.localeCompare(b.startTime));
  return sorted.every((hours, i) => i === 0 || hours.startTime >= (sorted[i - 1]?.endTime ?? ''));
};
const apart = { message: 'hours of the same day must not overlap' };

export const dayHoursSchema = z
  .array(timeRangeSchema.superRefine(checkHours))
  .min(1)
  .max(5)
  .refine(isApart, apart);

export const weeklyHoursSchema = z
  .array(openingHourSchema.superRefine(checkHours))
  .max(35)
  .refine(
    (list) => weekday.enumValues.every((day) => isApart(list.filter((h) => h.weekday === day))),
    apart,
  );

export type WeeklyHours = z.infer<typeof weeklyHoursSchema>;
export type DayHours = z.infer<typeof dayHoursSchema>;
