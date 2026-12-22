import { Inject, Injectable } from '@nestjs/common';
import { asc, count, eq, ne, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { AppError } from '../common/errors/app-error.js';
import { moneySchema } from '../common/money/money.js';
import { DB, type Db } from '../db/db.module.js';
import { isDbError, UNIQUE_VIOLATION } from '../db/errors.js';
import { planLimits, plans, subscriptions } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { FREE_PLAN, type Resource } from '../subscriptions/plan.service.js';
import { presentLimits } from '../subscriptions/plan-catalogue.service.js';
import type { AdminPlanDto, CreatePlanDto, UpdatePlanDto } from './admin-offer.contracts.js';
import { AuditService } from './audit.service.js';

const RESOURCES: Record<keyof UpdatePlanDto['limits'], Resource> = {
  monthlyReservations: 'monthly_reservations',
  services: 'services',
  photos: 'photos',
  teamMembers: 'team_members',
};

// The code never changes: the app names the plans by it.
@Injectable()
export class AdminPlanService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  // Cheapest first, also those no longer offered.
  async list(): Promise<AdminPlanDto[]> {
    const live = this.db
      .select({ total: count() })
      .from(subscriptions)
      .where(
        sql`${subscriptions.planId} = ${plans.id} AND ${ne(subscriptions.status, 'canceled')}`,
      );
    const [rows, limits] = await Promise.all([
      this.db
        .select({ plan: plans, subscribers: sql<number>`(${live})::int` })
        .from(plans)
        .orderBy(asc(plans.price), asc(plans.id)),
      this.db.select().from(planLimits),
    ]);
    return rows.map(({ plan, subscribers }) => ({
      id: plan.id,
      code: plan.code,
      price: moneySchema.parse({ amount: plan.price, currency: plan.currency }),
      limits: presentLimits(plan.id, limits),
      stripePriceId: plan.stripePriceId,
      active: plan.active,
      subscribers,
    }));
  }

  async create(actorId: string, { code, ...input }: CreatePlanDto): Promise<AdminPlanDto> {
    requireFreeStaysFree(code, input);
    const id = uuidv7();
    await this.save(async (tx) => {
      await tx.insert(plans).values({ id, code, ...columns(input) });
      await this.setLimits(tx, id, input);
      await this.record(tx, actorId, id, 'created', { code, ...input });
    });
    return this.one(id);
  }

  // New limits count at once, for everyone on the plan.
  async update(actorId: string, id: string, input: UpdatePlanDto): Promise<AdminPlanDto> {
    await this.save(async (tx) => {
      const code = await this.lock(tx, id);
      requireFreeStaysFree(code, input);
      await tx.update(plans).set(columns(input)).where(eq(plans.id, id));
      await tx.delete(planLimits).where(eq(planLimits.planId, id));
      await this.setLimits(tx, id, input);
      await this.record(tx, actorId, id, 'changed', input);
    });
    return this.one(id);
  }

  async remove(actorId: string, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const code = await this.lock(tx, id);
      if (code === FREE_PLAN) throw new AppError('plan.free_is_fixed');
      const used = await tx
        .select({ id: subscriptions.id })
        .from(subscriptions)
        .where(eq(subscriptions.planId, id))
        .limit(1);
      if (used.length > 0) throw new AppError('plan.in_use');
      await tx.delete(plans).where(eq(plans.id, id));
      await this.record(tx, actorId, id, 'deleted', { code });
    });
  }

  private async one(id: string): Promise<AdminPlanDto> {
    const plan = (await this.list()).find((found) => found.id === id);
    if (!plan) throw new AppError('common.not_found');
    return plan;
  }

  private async save(work: (tx: Tx) => Promise<void>): Promise<void> {
    try {
      await this.db.transaction(work);
    } catch (error) {
      if (isDbError(error, UNIQUE_VIOLATION)) throw new AppError('plan.exists');
      throw error;
    }
  }

  private async lock(tx: Tx, id: string): Promise<string> {
    const [plan] = await tx
      .select({ code: plans.code })
      .from(plans)
      .where(eq(plans.id, id))
      .for('update');
    if (!plan) throw new AppError('common.not_found');
    return plan.code;
  }

  private async setLimits(tx: Tx, planId: string, { limits }: UpdatePlanDto): Promise<void> {
    const rows = Object.entries(RESOURCES).flatMap(([name, resource]) => {
      const maxAmount = limits[name as keyof typeof limits];
      return maxAmount === null ? [] : [{ planId, resource, maxAmount }];
    });
    if (rows.length > 0) await tx.insert(planLimits).values(rows);
  }

  private record(tx: Tx, actorId: string, id: string, what: string, details: object) {
    return this.audit.record(tx, {
      actorId,
      action: `plan.${what}`,
      entityType: 'plan',
      entityId: id,
      details,
    });
  }
}

const columns = ({ price, stripePriceId, active }: UpdatePlanDto) => ({
  price: price.amount,
  currency: price.currency,
  stripePriceId,
  active,
});

// Everyone without a subscription is on it.
function requireFreeStaysFree(code: string, { price, active }: UpdatePlanDto): void {
  if (code === FREE_PLAN && (price.amount > 0 || !active)) {
    throw new AppError('plan.free_is_fixed');
  }
}
