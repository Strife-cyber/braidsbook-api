import { Injectable } from '@nestjs/common';
import { and, count, eq, sql } from 'drizzle-orm';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import {
  couponRedemptions,
  coupons,
  promoCodeRedemptions,
  promoCodes,
  reservations,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { discountAmount } from './discount.js';

type Purchase = {
  clientId: string;
  salonId: string | null;
  total: number;
  currency: string;
  couponCode?: string | undefined;
  promoCode?: string | undefined;
};

export type Discount = { kind: 'coupon' | 'promo_code'; id: string; amount: number };

const termsOf = <T extends typeof coupons | typeof promoCodes>(table: T) => ({
  discountType: table.discountType,
  discountValue: table.discountValue,
  maxDiscount: table.maxDiscount,
});

// A cancelled or refused booking gives its code back, so a redemption row means "used".
@Injectable()
export class DiscountService {
  constructor(private readonly clock: Clock) {}

  // Locks the code until the transaction ends, so it cannot be used twice at the same moment.
  async find(tx: Tx, purchase: Purchase): Promise<Discount | null> {
    if (purchase.couponCode) return this.coupon(tx, purchase, purchase.couponCode);
    if (purchase.promoCode) return this.promoCode(tx, purchase, purchase.promoCode);
    return null;
  }

  async redeem(tx: Tx, reservationId: string, { kind, id, amount }: Discount): Promise<void> {
    if (kind === 'coupon') {
      await tx.insert(couponRedemptions).values({ couponId: id, reservationId, amount });
    } else {
      await tx.insert(promoCodeRedemptions).values({ promoCodeId: id, reservationId, amount });
    }
  }

  async giveBack(tx: Tx, reservationId: string): Promise<void> {
    await tx.delete(couponRedemptions).where(eq(couponRedemptions.reservationId, reservationId));
    await tx
      .delete(promoCodeRedemptions)
      .where(eq(promoCodeRedemptions.reservationId, reservationId));
  }

  // To the booking that replaces this one, worked out again on its price. When the new price is
  // below the minimum of the code, the client simply gets it back.
  async move(tx: Tx, fromId: string, toId: string, total: number): Promise<void> {
    const [coupon] = await tx
      .select({ id: coupons.id, minAmount: coupons.minAmount, ...termsOf(coupons) })
      .from(couponRedemptions)
      .innerJoin(coupons, eq(coupons.id, couponRedemptions.couponId))
      .where(eq(couponRedemptions.reservationId, fromId));
    const [promo] = await tx
      .select({ id: promoCodes.id, minAmount: promoCodes.minAmount, ...termsOf(promoCodes) })
      .from(promoCodeRedemptions)
      .innerJoin(promoCodes, eq(promoCodes.id, promoCodeRedemptions.promoCodeId))
      .where(eq(promoCodeRedemptions.reservationId, fromId));
    await this.giveBack(tx, fromId);
    const code = coupon ?? promo;
    if (!code || total < code.minAmount) return;
    const kind = coupon ? 'coupon' : 'promo_code';
    await this.redeem(tx, toId, { kind, id: code.id, amount: discountAmount(code, total) });
  }

  private async coupon(tx: Tx, purchase: Purchase, code: string): Promise<Discount> {
    const [coupon] = await tx
      .select()
      .from(coupons)
      .where(and(eq(coupons.code, code), eq(coupons.clientId, purchase.clientId)))
      .for('update');
    if (!coupon || !this.isCurrent(coupon)) throw new AppError('discount.invalid');
    const used = await tx
      .select({ id: couponRedemptions.couponId })
      .from(couponRedemptions)
      .where(eq(couponRedemptions.couponId, coupon.id));
    if (used.length > 0) throw new AppError('discount.invalid');
    this.requireFits(coupon, purchase);
    return { kind: 'coupon', id: coupon.id, amount: discountAmount(coupon, purchase.total) };
  }

  // Once per client, up to its number of uses. Typed in small or capital letters.
  private async promoCode(tx: Tx, purchase: Purchase, code: string): Promise<Discount> {
    const [promo] = await tx
      .select()
      .from(promoCodes)
      .where(eq(sql`upper(${promoCodes.code})`, code.toUpperCase()))
      .for('update');
    const wrongSalon = promo?.salonId && promo.salonId !== purchase.salonId;
    if (!promo?.active || !this.isCurrent(promo) || wrongSalon) {
      throw new AppError('discount.invalid');
    }
    const used = eq(promoCodeRedemptions.promoCodeId, promo.id);
    const [[all], [mine]] = await Promise.all([
      tx.select({ total: count() }).from(promoCodeRedemptions).where(used),
      tx
        .select({ total: count() })
        .from(promoCodeRedemptions)
        .innerJoin(reservations, eq(reservations.id, promoCodeRedemptions.reservationId))
        .where(and(used, eq(reservations.clientId, purchase.clientId))),
    ]);
    const isUsedUp = promo.maxUses !== null && (all?.total ?? 0) >= promo.maxUses;
    if (isUsedUp || (mine?.total ?? 0) > 0) throw new AppError('discount.invalid');
    this.requireFits(promo, purchase);
    return { kind: 'promo_code', id: promo.id, amount: discountAmount(promo, purchase.total) };
  }

  private isCurrent(code: { validFrom: Date; validUntil: Date | null }): boolean {
    const now = this.clock.now();
    return code.validFrom <= now && (code.validUntil === null || code.validUntil > now);
  }

  private requireFits(
    code: { currencyCode: string | null; minAmount: number },
    { currency, total }: Purchase,
  ): void {
    if (code.currencyCode && code.currencyCode !== currency) {
      throw new AppError('discount.wrong_currency');
    }
    if (total < code.minAmount) throw new AppError('discount.minimum_not_reached');
  }
}
