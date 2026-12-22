import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../../common/money/money.js';
import { ratingSchema } from '../../professionals/hairdresser.contracts.js';
import { personSchema } from '../../professionals/salon.contracts.js';
import { reservationSchema } from '../reservation.contracts.js';
import { statsSchema } from './stats.contracts.js';

const total = z.number().int();

export const salonStatsSchema = statsSchema.omit({ upcoming: true }).extend({
  // One point per day, or per month (its first day) for a year. Reservations leave out the
  // refused and cancelled ones.
  timeline: z.array(z.object({ date: z.iso.date(), reservations: total, revenue: moneySchema })),
  // The active team, and whoever left but worked in the period. Best revenue first.
  hairdressers: z.array(
    personSchema.extend({
      reservations: total,
      revenue: moneySchema,
      previousRevenue: moneySchema,
      trendPercent: z.number().nullable(),
      rating: ratingSchema,
    }),
  ),
});

const activity = z.object({ reservations: total, revenue: moneySchema, newClients: total });

export const HAIRDRESSER_STATES = ['away', 'busy', 'available', 'off'] as const;

export const salonDashboardSchema = z.object({
  date: z.iso.date(),
  timezone: z.string(),
  today: activity.extend({
    byStatus: statsSchema.shape.reservations.shape.byStatus,
    // With the accepted appointments still to come.
    expectedRevenue: moneySchema,
    workingMinutes: total,
    bookedMinutes: total,
  }),
  yesterday: activity,
  sameDayLastWeek: activity,
  week: activity,
  month: activity,
  clients: total,
  rating: ratingSchema,
  team: z.object({ active: total, total }),
  hairdressers: z.array(
    personSchema.extend({
      state: z.enum(HAIRDRESSER_STATES),
      reservations: total,
      revenue: moneySchema,
      next: z.object({ startsAt: z.iso.datetime(), clientName: z.string() }).nullable(),
    }),
  ),
  // The next ten of today.
  upcoming: z.array(reservationSchema),
});

export class SalonStatsDto extends createZodDto(salonStatsSchema) {}
export class SalonDashboardDto extends createZodDto(salonDashboardSchema) {}
