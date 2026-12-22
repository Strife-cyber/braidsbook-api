import { Injectable } from '@nestjs/common';
import { and, count, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { Clock } from '../common/clock/clock.js';
import type { Db } from '../db/db.module.js';
import { places, reservations } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { PlanService } from './plan.service.js';

// In the timezone of each booking.
const month = sql<string>`to_char(${reservations.startsAt} AT TIME ZONE ${places.timezone}, 'YYYY-MM')`;
const isCounted = notInArray(reservations.status, ['refused', 'cancelled']);

// The plan is the salon owner's for salon staff, otherwise the hairdresser's own.
export type Subscriber = { hairdresserId: string; planOwnerId: string };

@Injectable()
export class BookingQuotaService {
  constructor(
    private readonly clock: Clock,
    private readonly plans: PlanService,
  ) {}

  // Months ("2030-01", in the timezone of each booking) in which a hairdresser takes no more bookings.
  async fullMonths(db: Db | Tx, people: Subscriber[]): Promise<Map<string, Set<string>>> {
    const full = new Map<string, Set<string>>();
    if (people.length === 0) return full;
    const limits = await this.plans.limits(
      db,
      [...new Set(people.map((p) => p.planOwnerId))],
      'monthly_reservations',
    );
    const limited = people.filter((p) => limits.get(p.planOwnerId) !== undefined);
    if (limited.length === 0) return full;

    const counts = await db
      .select({
        hairdresserId: reservations.hairdresserId,
        month,
        total: sql<number>`count(*)::int`,
      })
      .from(reservations)
      .innerJoin(places, eq(places.id, reservations.placeId))
      .where(
        and(
          inArray(
            reservations.hairdresserId,
            limited.map((p) => p.hairdresserId),
          ),
          isCounted,
          sql`${reservations.startsAt} > ${this.clock.now().toISOString()}::timestamptz - interval '32 days'`,
        ),
      )
      .groupBy(reservations.hairdresserId, month);
    for (const { hairdresserId, planOwnerId } of limited) {
      const limit = limits.get(planOwnerId) ?? Number.POSITIVE_INFINITY;
      const months = counts.filter((c) => c.hairdresserId === hairdresserId && c.total >= limit);
      full.set(hairdresserId, new Set(months.map((c) => c.month)));
    }
    return full;
  }

  async usedIn(db: Db, hairdresserId: string, wanted: string): Promise<number> {
    const [row] = await db
      .select({ total: count() })
      .from(reservations)
      .innerJoin(places, eq(places.id, reservations.placeId))
      .where(and(eq(reservations.hairdresserId, hairdresserId), isCounted, eq(month, wanted)));
    return row?.total ?? 0;
  }
}
