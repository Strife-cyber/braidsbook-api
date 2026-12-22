import { Inject, Injectable } from '@nestjs/common';
import { eq, sum } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { z } from 'zod';
import { Clock } from '../common/clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import { loyaltyPointEntries } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { type Setting, SettingsService } from '../settings/settings.service.js';

const points = z.number().int().min(0);

// Zero turns a reason off.
const loyaltyPoints = {
  key: 'loyalty.points',
  value: z.object({ registration: points, booking: points, review: points }),
  fallback: { registration: 15, booking: 10, review: 5 },
} satisfies Setting<Record<string, number>>;

type Reason = keyof typeof loyaltyPoints.fallback;

@Injectable()
export class LoyaltyPoints {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly settings: SettingsService,
  ) {}

  // Part of the change that earns them; the caller makes sure it happens once.
  async earn(tx: Tx, clientId: string, reason: Reason, reservationId?: string): Promise<void> {
    const amount = (await this.settings.get(loyaltyPoints, tx))[reason];
    if (amount > 0) await this.add(tx, { clientId, reason, reservationId, points: amount });
  }

  async spend(tx: Tx, clientId: string, amount: number): Promise<void> {
    await this.add(tx, { clientId, reason: 'coupon', points: -amount });
  }

  async balance(clientId: string, db: Db | Tx = this.db): Promise<number> {
    const [row] = await db
      .select({ total: sum(loyaltyPointEntries.points).mapWith(Number) })
      .from(loyaltyPointEntries)
      .where(eq(loyaltyPointEntries.clientId, clientId));
    return row?.total ?? 0;
  }

  private async add(
    tx: Tx,
    entry: Omit<typeof loyaltyPointEntries.$inferInsert, 'id' | 'createdAt'>,
  ): Promise<void> {
    await tx
      .insert(loyaltyPointEntries)
      .values({ ...entry, id: uuidv7(), createdAt: this.clock.now() });
  }
}
