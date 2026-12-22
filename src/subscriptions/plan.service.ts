import { Injectable } from '@nestjs/common';
import { and, eq, gt, inArray } from 'drizzle-orm';
import { Clock } from '../common/clock/clock.js';
import type { Db } from '../db/db.module.js';
import { planLimits, type planResource, plans, subscriptions } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';

export const FREE_PLAN = 'free';
export type Resource = (typeof planResource.enumValues)[number];

@Injectable()
export class PlanService {
  constructor(private readonly clock: Clock) {}

  // What each plan owner may have of a resource. Owners with no limit are left out.
  async limits(db: Db | Tx, ownerIds: string[], resource: Resource): Promise<Map<string, number>> {
    const onResource = and(eq(planLimits.planId, plans.id), eq(planLimits.resource, resource));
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
        .where(and(inArray(subscriptions.userId, ownerIds), this.isCurrent())),
    ]);
    const limits = new Map<string, number>();
    for (const ownerId of ownerIds) {
      const plan = paid.find((row) => row.userId === ownerId);
      const max = plan ? plan.max : free?.max;
      if (max !== null && max !== undefined) limits.set(ownerId, max);
    }
    return limits;
  }

  async isPaid(db: Db | Tx, ownerId: string): Promise<boolean> {
    const paid = await db
      .select({ id: subscriptions.id })
      .from(subscriptions)
      .innerJoin(plans, eq(plans.id, subscriptions.planId))
      .where(and(eq(subscriptions.userId, ownerId), gt(plans.price, 0), this.isCurrent()))
      .limit(1);
    return paid.length > 0;
  }

  // Without a current subscription they are on the free plan.
  async codeOf(db: Db | Tx, ownerId: string): Promise<string> {
    const [current] = await db
      .select({ code: plans.code })
      .from(subscriptions)
      .innerJoin(plans, eq(plans.id, subscriptions.planId))
      .where(and(eq(subscriptions.userId, ownerId), this.isCurrent()));
    return current?.code ?? FREE_PLAN;
  }

  private isCurrent() {
    return and(
      inArray(subscriptions.status, ['trialing', 'active']),
      gt(subscriptions.currentPeriodEnd, this.clock.now()),
    );
  }
}
