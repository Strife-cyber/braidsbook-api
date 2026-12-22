import { Inject, Injectable } from '@nestjs/common';
import { and, count, eq, sum } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { z } from 'zod';
import { Clock } from '../common/clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import { loyaltyPointEntries, referrals, reservations } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { type Setting, SettingsService } from '../settings/settings.service.js';

const points = z.number().int().min(0);

// Zero turns a reason off.
export const loyaltyPoints = {
  key: 'loyalty.points',
  value: z.object({
    registration: points,
    booking: points,
    review: points,
    // For the sponsor.
    referral_first_booking: points,
  }),
  fallback: { registration: 15, booking: 10, review: 5, referral_first_booking: 20 },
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

  // The client earns for the booking, and whoever referred them for the first one. The lock on the
  // referral makes two bookings completed at once count one after the other.
  async afterCompletion(tx: Tx, booking: { id: string; clientId: string }): Promise<void> {
    await this.earn(tx, booking.clientId, 'booking', booking.id);
    const [referral] = await tx
      .select({ sponsorId: referrals.sponsorId })
      .from(referrals)
      .where(eq(referrals.referredId, booking.clientId))
      .for('update');
    if (!referral) return;
    const [completed] = await tx
      .select({ total: count() })
      .from(reservations)
      .where(
        and(eq(reservations.clientId, booking.clientId), eq(reservations.status, 'completed')),
      );
    if (completed?.total !== 1) return;
    await this.earn(tx, referral.sponsorId, 'referral_first_booking', booking.id);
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
