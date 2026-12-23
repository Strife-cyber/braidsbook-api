import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../../common/money/money.js';
import { personSchema } from '../../common/shared.contracts.js';
import { statsSchema } from './stats.contracts.js';

const DAY_MS = 86_400_000;
const total = z.number().int();
// One amount per currency: they cannot be added up.
const revenue = z.array(moneySchema);

export const GROUPINGS = ['day', 'month', 'year'] as const;
export type Grouping = (typeof GROUPINGS)[number];

// By the date of the appointment where it takes place. Served: it took place.
export const platformStatsSchema = z.object({
  reservations: statsSchema.shape.reservations,
  served: total,
  // Discounts taken off.
  revenue,
  // Oldest first, those with nothing served left out: "2026-12-22", "2026-12" or "2026".
  periods: z.array(
    z.object({ period: z.string(), served: total, revenue }).meta({ id: 'RevenuePeriodDto' }),
  ),
  // The ten who served most, and the ten hairstyles most often done.
  topHairdressers: z.array(
    personSchema.extend({ served: total, revenue }).meta({ id: 'TopHairdresserDto' }),
  ),
  topHairstyles: z.array(
    z
      .object({
        id: z.uuid(),
        name: z.string(),
        isOfficial: z.boolean(),
        served: total,
      })
      .meta({ id: 'TopHairstyleDto' }),
  ),
});

export class PlatformStatsQueryDto extends createZodDto(
  z
    .object({
      // Both days included.
      from: z.iso.date(),
      to: z.iso.date(),
      groupBy: z.enum(GROUPINGS).meta({ id: 'StatsGrouping' }).default('month'),
    })
    .refine(({ from, to }) => from <= to, { path: ['to'], message: 'not before the start' })
    .refine(
      ({ from, to, groupBy }) =>
        groupBy !== 'day' || Date.parse(to) - Date.parse(from) <= 366 * DAY_MS,
      { path: ['groupBy'], message: 'by day, a year at most' },
    ),
) {}
export class PlatformStatsDto extends createZodDto(platformStatsSchema) {}
