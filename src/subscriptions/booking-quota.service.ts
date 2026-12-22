import { Injectable } from '@nestjs/common';
import { and, eq, gt, inArray, notInArray, sql } from 'drizzle-orm';
import { Clock } from '../common/clock/clock.js';
import type { Db } from '../db/db.module.js';
import { places, planLimits, plans, reservations, subscriptions } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';

const FREE_PLAN = 'free';
const RESOURCE = 'monthly_reservations';

// The plan is the salon owner's for salon staff, otherwise the hairdresser's own.
export type Subscriber = { hairdresserId: string; planOwnerId: string };

@Injectable()
export class BookingQuotaService {
  constructor(private readonly clock: Clock) {}

  // Months ("2030-01", in the timezone of each booking) in which a hairdresser takes no more bookings.
  async fullMonths(db: Db | Tx, people: Subscriber[]): Promise<Map<string, Set<string>>> {
    const full = new Map<string, Set<string>>();
    if (people.length === 0) return full;
    const limits = await this.limits(db, [...new Set(people.map((p) => p.planOwnerId))]);
    const limited = people.filter((p) => limits.get(p.planOwnerId) !== undefined);
    if (limited.length === 0) return full;

    const month = sql<string>`to_char(${reservations.startsAt} AT TIME ZONE ${places.timezone}, 'YYYY-MM')`;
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
          notInArray(reservations.status, ['refused', 'cancelled']),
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

  // Owners with no limit are left out.
  private async limits(db: Db | Tx, ownerIds: string[]): Promise<Map<string, number>> {
    const onResource = and(eq(planLimits.planId, plans.id), eq(planLimits.resource, RESOURCE));
    const [[free], paid] = await Promise.all([
      db
        .select({ max: planLimits.maxAmount })
        .from(plans)
        .innerJoin(planLimits, onResource)
        .where(eq(plans.code, FREE_PLAN)),
      db
        .select({ userId: subscriptions.userId, max: planLimits.maxAmount })
        .from(subscriptions)
        .innerJoin(plans, eq(plans.id, subscriptions.planId))
        .leftJoin(planLimits, onResource)
        .where(
          and(
            inArray(subscriptions.userId, ownerIds),
            inArray(subscriptions.status, ['trialing', 'active']),
            gt(subscriptions.currentPeriodEnd, this.clock.now()),
          ),
        ),
    ]);
    const limits = new Map<string, number>();
    for (const ownerId of ownerIds) {
      const plan = paid.find((row) => row.userId === ownerId);
      const max = plan ? plan.max : free?.max;
      if (max !== null && max !== undefined) limits.set(ownerId, max);
    }
    return limits;
  }
}
