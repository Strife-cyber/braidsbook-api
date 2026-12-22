import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../../common/money/money.js';
import { reservationStatus } from '../../db/schema/index.js';
import { ratingSchema } from '../../professionals/hairdresser.contracts.js';
import { STATS_PERIODS } from './stats-period.js';

const total = z.number().int();

export const statsSchema = z.object({
  period: z.object({ type: z.enum(STATS_PERIODS), from: z.iso.date(), to: z.iso.date() }),
  // Appointments that took place, discounts taken off.
  revenue: z.object({
    total: moneySchema,
    previous: moneySchema,
    trendPercent: z.number().nullable(),
  }),
  reservations: z.object({
    total,
    byStatus: z.record(z.enum(reservationStatus.enumValues), total),
  }),
  // Recurring: served at least twice, ever. New: never served before this period.
  clients: z.object({ total, recurring: total, new: total }),
  rating: ratingSchema,
  topServices: z.array(
    z.object({ hairstyleId: z.uuid(), name: z.string(), count: total, revenue: moneySchema }),
  ),
  upcoming: z.array(
    z.object({
      reservationId: z.uuid(),
      startsAt: z.iso.datetime(),
      clientName: z.string(),
      hairstyleName: z.string(),
    }),
  ),
});

export class StatsQueryDto extends createZodDto(
  z.object({ period: z.enum(STATS_PERIODS).default('month') }),
) {}
export class StatsDto extends createZodDto(statsSchema) {}
