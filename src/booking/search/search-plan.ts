import { z } from 'zod';
import { defineJob } from '../../jobs/job.js';
import type { Setting } from '../../settings/settings.service.js';

const MINUTE_MS = 60_000;
const positive = z.number().int().min(1);

const settingsSchema = z
  .object({
    enabled: z.boolean(),
    // How long the first hairdresser has to answer.
    delayMinutes: z.number().int().min(0),
    // The search ends at least this long before the appointment.
    leadMinutes: z.number().int().min(0),
    durationMinutes: positive,
    startKm: positive,
    stepKm: positive,
    maxKm: positive.max(500),
    maxOpenOffers: positive,
    maxOpenPerHairdresser: positive,
  })
  .refine((value) => value.startKm <= value.maxKm);
export type SearchSettings = z.infer<typeof settingsSchema>;

export const searchSettings: Setting<SearchSettings> = {
  key: 'reservation_search',
  value: settingsSchema,
  fallback: {
    enabled: true,
    delayMinutes: 240,
    leadMinutes: 120,
    durationMinutes: 40,
    startKm: 5,
    stepKm: 5,
    maxKm: 30,
    maxOpenOffers: 10,
    maxOpenPerHairdresser: 3,
  },
};

export const openSearch = defineJob('search.open', z.object({ reservationId: z.uuid() }));
export const widenSearch = defineJob(
  'search.widen',
  z.object({ reservationId: z.uuid(), radiusKm: positive }),
);
export const closeSearch = defineJob('search.close', z.object({ reservationId: z.uuid() }));

export const latestEnd = (startsAt: Date, settings: SearchSettings) =>
  new Date(startsAt.getTime() - settings.leadMinutes * MINUTE_MS);

// After the delay, or at once when the appointment is too close to wait. Null: too late to search.
export function openingTime(now: Date, startsAt: Date, settings: SearchSettings): Date | null {
  const latest = latestEnd(startsAt, settings);
  if (latest <= now) return null;
  const usual = new Date(now.getTime() + settings.delayMinutes * MINUTE_MS);
  return usual < latest ? usual : now;
}

export function searchEnd(now: Date, startsAt: Date, settings: SearchSettings): Date | null {
  const latest = latestEnd(startsAt, settings);
  if (latest <= now) return null;
  const usual = new Date(now.getTime() + settings.durationMinutes * MINUTE_MS);
  return usual < latest ? usual : latest;
}

type Widening = { at: Date; radiusKm: number };

// Every radius gets an equal part of the time, the largest one included.
export function widenings(from: Date, until: Date, settings: SearchSettings): Widening[] {
  const radii: number[] = [];
  for (let km = settings.startKm; km < settings.maxKm; km += settings.stepKm) radii.push(km);
  radii.push(settings.maxKm);
  const part = (until.getTime() - from.getTime()) / radii.length;
  return radii.map((radiusKm, i) => ({ at: new Date(from.getTime() + i * part), radiusKm }));
}

export function radiusAt(now: Date, from: Date, until: Date, settings: SearchSettings): number {
  const reached = widenings(from, until, settings).filter((step) => step.at <= now);
  return reached.at(-1)?.radiusKm ?? settings.startKm;
}
