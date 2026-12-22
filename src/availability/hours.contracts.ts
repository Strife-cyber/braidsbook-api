import { z } from 'zod';
import { weekday } from '../db/schema/index.js';

type Hours = { startTime: string; endTime: string };

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM');
const isForward = (hours: Hours) => hours.endTime > hours.startTime;
const forward = { path: ['endTime'], message: 'endTime must be after startTime' };

// HH:MM compares correctly as text.
const isApart = (list: Hours[]): boolean => {
  const sorted = list.toSorted((a, b) => a.startTime.localeCompare(b.startTime));
  return sorted.every((hours, i) => i === 0 || hours.startTime >= (sorted[i - 1]?.endTime ?? ''));
};
const apart = { message: 'hours of the same day must not overlap' };

const shiftSchema = z.object({ startTime: time, endTime: time });

export const dayHoursSchema = z
  .array(shiftSchema.refine(isForward, forward))
  .min(1)
  .max(5)
  .refine(isApart, apart);

export const weeklyHoursSchema = z
  .array(shiftSchema.extend({ weekday: z.enum(weekday.enumValues) }).refine(isForward, forward))
  .max(35)
  .refine(
    (list) => weekday.enumValues.every((day) => isApart(list.filter((h) => h.weekday === day))),
    apart,
  );

export type WeeklyHours = z.infer<typeof weeklyHoursSchema>;
export type DayHours = z.infer<typeof dayHoursSchema>;
