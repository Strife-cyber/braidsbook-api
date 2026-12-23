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
function checkFormat(hours: Hours, ctx: z.RefinementCtx): void {
  for (const field of ['startTime', 'endTime'] as const) {
    const time: unknown = hours?.[field];
    if (typeof time !== 'string' || TIME.test(time)) continue;
    ctx.addIssue({ code: 'invalid_format', format: 'regex', path: [field], message: 'HH:MM' });
  }
}
const isForward = (hours: Hours) => hours.endTime > hours.startTime;
const forward = { path: ['endTime'], message: 'endTime must be after startTime' };
const hoursChecks = [
  // Also when another field is wrong, so every wrong field is reported at once.
  z.superRefine(checkFormat, { when: () => true }),
  z.refine<Hours>(isForward, forward),
];

// HH:MM compares correctly as text.
const isApart = (list: Hours[]): boolean => {
  const sorted = list.toSorted((a, b) => a.startTime.localeCompare(b.startTime));
  return sorted.every((hours, i) => i === 0 || hours.startTime >= (sorted[i - 1]?.endTime ?? ''));
};
const apart = { message: 'hours of the same day must not overlap' };

export const dayHoursSchema = z
  .array(timeRangeSchema.check(...hoursChecks))
  .min(1)
  .max(5)
  .refine(isApart, apart);

export const weeklyHoursSchema = z
  .array(openingHourSchema.check(...hoursChecks))
  .max(35)
  .refine(
    (list) => weekday.enumValues.every((day) => isApart(list.filter((h) => h.weekday === day))),
    apart,
  );

export type WeeklyHours = z.infer<typeof weeklyHoursSchema>;
export type DayHours = z.infer<typeof dayHoursSchema>;
