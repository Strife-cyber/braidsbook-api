import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../../common/money/money.js';
import { personSchema, ratingSchema } from '../../common/shared.contracts.js';
import { reservationSchema } from '../reservation.contracts.js';
import { statsSchema } from './stats.contracts.js';

const total = z.number().int();

export const salonStatsSchema = statsSchema.omit({ upcoming: true }).extend({
  // One point per day, or per month (its first day) for a year. Reservations leave out the
  // refused and cancelled ones.
  timeline: z.array(
    z
      .object({ date: z.iso.date(), reservations: total, revenue: moneySchema })
      .meta({ id: 'StatsPointDto' }),
  ),
  // The active team, and whoever left but worked in the period. Best revenue first.
  hairdressers: z.array(
    personSchema
      .extend({
        reservations: total,
        revenue: moneySchema,
        previousRevenue: moneySchema,
        trendPercent: z.number().nullable(),
        rating: ratingSchema,
      })
      .meta({ id: 'HairdresserStatsDto' }),
  ),
});

const activity = z
  .object({ reservations: total, revenue: moneySchema, newClients: total })
  .meta({ id: 'SalonActivityDto' });

export const HAIRDRESSER_STATES = ['away', 'busy', 'available', 'off'] as const;

export const salonDashboardSchema = z.object({
  date: z.iso.date(),
  timezone: z.string(),
  today: activity
    .extend({
      byStatus: statsSchema.shape.reservations.shape.byStatus,
      // With the accepted appointments still to come.
      expectedRevenue: moneySchema,
      workingMinutes: total,
      bookedMinutes: total,
    })
    .meta({ id: 'SalonTodayDto' }),
  yesterday: activity,
  sameDayLastWeek: activity,
  week: activity,
  month: activity,
  clients: total,
  rating: ratingSchema,
  team: z.object({ active: total, total }).meta({ id: 'TeamSizeDto' }),
  hairdressers: z.array(
    personSchema
      .extend({
        state: z.enum(HAIRDRESSER_STATES).meta({ id: 'HairdresserState' }),
        reservations: total,
        revenue: moneySchema,
        next: z
          .object({ startsAt: z.iso.datetime(), clientName: z.string() })
          .meta({ id: 'NextAppointmentDto' })
          .nullable(),
      })
      .meta({ id: 'HairdresserTodayDto' }),
  ),
  // The next ten of today.
  upcoming: z.array(reservationSchema),
});

export class SalonStatsDto extends createZodDto(salonStatsSchema) {}
export class SalonDashboardDto extends createZodDto(salonDashboardSchema) {}
