import { Inject, Injectable } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { loyaltyRewards } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { discountColumns, presentDiscount } from '../marketing/discount-terms.js';
import type { AdminRewardDto, SaveRewardDto } from './admin-offer.contracts.js';
import { AuditService } from './audit.service.js';

// A client who takes a reward gets a coupon of their own, so changing or deleting the reward
// never touches the coupons already given.
@Injectable()
export class AdminRewardService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  // Cheapest first, also those switched off.
  async list(): Promise<AdminRewardDto[]> {
    const rows = await this.db
      .select()
      .from(loyaltyRewards)
      .orderBy(asc(loyaltyRewards.pointsCost), asc(loyaltyRewards.id));
    return rows.map(present);
  }

  create(actorId: string, input: SaveRewardDto): Promise<AdminRewardDto> {
    return this.db.transaction(async (tx) => {
      const [saved] = await tx
        .insert(loyaltyRewards)
        .values({ id: uuidv7(), ...columns(input) })
        .returning();
      if (!saved) throw new Error('The reward was not saved');
      await this.record(tx, actorId, saved.id, 'created', input);
      return present(saved);
    });
  }

  update(actorId: string, id: string, input: SaveRewardDto): Promise<AdminRewardDto> {
    return this.db.transaction(async (tx) => {
      const [saved] = await tx
        .update(loyaltyRewards)
        .set(columns(input))
        .where(eq(loyaltyRewards.id, id))
        .returning();
      if (!saved) throw new AppError('common.not_found');
      await this.record(tx, actorId, id, 'changed', input);
      return present(saved);
    });
  }

  async remove(actorId: string, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [removed] = await tx
        .delete(loyaltyRewards)
        .where(eq(loyaltyRewards.id, id))
        .returning({ name: loyaltyRewards.name });
      if (!removed) throw new AppError('common.not_found');
      await this.record(tx, actorId, id, 'deleted', removed);
    });
  }

  private record(tx: Tx, actorId: string, id: string, what: string, details: object) {
    return this.audit.record(tx, {
      actorId,
      action: `loyalty_reward.${what}`,
      entityType: 'loyalty_reward',
      entityId: id,
      details,
    });
  }
}

const columns = (input: SaveRewardDto) => ({
  name: input.name,
  pointsCost: input.pointsCost,
  validDays: input.validDays,
  active: input.active,
  ...discountColumns(input),
});

const present = (reward: typeof loyaltyRewards.$inferSelect): AdminRewardDto => ({
  id: reward.id,
  name: reward.name,
  pointsCost: reward.pointsCost,
  validDays: reward.validDays,
  active: reward.active,
  ...presentDiscount(reward),
});
