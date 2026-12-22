import { Inject, Injectable } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { moneySchema } from '../common/money/money.js';
import { DB, type Db } from '../db/db.module.js';
import { planLimits, plans } from '../db/schema/index.js';
import type { PlanListDto } from './plan.contracts.js';
import type { Resource } from './plan.service.js';

@Injectable()
export class PlanCatalogueService {
  constructor(@Inject(DB) private readonly db: Db) {}

  // Cheapest first. The app names and describes them from their code, in the user's language.
  async list(): Promise<PlanListDto> {
    const [offered, limits] = await Promise.all([
      this.db
        .select()
        .from(plans)
        .where(eq(plans.active, true))
        .orderBy(asc(plans.price), asc(plans.id)),
      this.db.select().from(planLimits),
    ]);
    return offered.map(({ id, code, price, currency }) => ({
      id,
      code,
      price: { amount: price, currency: moneySchema.shape.currency.parse(currency) },
      limits: presentLimits(id, limits),
    }));
  }
}

// No row means no limit.
export function presentLimits(planId: string, limits: (typeof planLimits.$inferSelect)[]) {
  const max = (resource: Resource) =>
    limits.find((limit) => limit.planId === planId && limit.resource === resource)?.maxAmount ??
    null;
  return {
    monthlyReservations: max('monthly_reservations'),
    services: max('services'),
    photos: max('photos'),
    teamMembers: max('team_members'),
  };
}
