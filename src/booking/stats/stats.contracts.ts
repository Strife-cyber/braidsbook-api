import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../../common/money/money.js';
import { ratingSchema, reservationStatusSchema } from '../../common/shared.contracts.js';
import { statsPeriodSchema } from './stats-period.js';

const total = z.number().int();

export const statsSchema = z.object({
  period: z
    .object({ type: statsPeriodSchema, from: z.iso.date(), to: z.iso.date() })
    .meta({ id: 'StatsPeriodDto' }),
  // Appointments that took place, discounts taken off.
  revenue: z
    .object({
      total: moneySchema,
      previous: moneySchema,
      trendPercent: z.number().nullable(),
    })
    .meta({ id: 'RevenueTrendDto' }),
  reservations: z
    .object({
      total,
      byStatus: z.record(reservationStatusSchema, total),
    })
    .meta({ id: 'ReservationCountsDto' }),
  // Recurring: served at least twice, ever. New: never served before this period.
  clients: z.object({ total, recurring: total, new: total }).meta({ id: 'ClientCountsDto' }),
  rating: ratingSchema,
  topServices: z.array(
    z
      .object({ hairstyleId: z.uuid(), name: z.string(), count: total, revenue: moneySchema })
      .meta({ id: 'TopServiceDto' }),
  ),
  upcoming: z.array(
    z
      .object({
        reservationId: z.uuid(),
        startsAt: z.iso.datetime(),
        clientName: z.string(),
        hairstyleName: z.string(),
      })
      .meta({ id: 'UpcomingAppointmentDto' }),
  ),
});

export class StatsQueryDto extends createZodDto(
  z.object({ period: statsPeriodSchema.default('month') }),
) {}
export class StatsDto extends createZodDto(statsSchema) {}
