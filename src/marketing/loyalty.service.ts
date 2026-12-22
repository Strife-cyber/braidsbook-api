import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, gt, inArray, isNull, lte, or } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { Clock } from '../common/clock/clock.js';
import { randomCode } from '../common/codes/random-code.js';
import { AppError } from '../common/errors/app-error.js';
import { moneySchema } from '../common/money/money.js';
import { makePage } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import {
  countries,
  couponRedemptions,
  coupons,
  loyaltyRewards,
  userProfiles,
  users,
} from '../db/schema/index.js';
import type { DiscountTerms } from './discount.js';
import type { CouponDto, CouponPageDto, ListCouponsDto, LoyaltyDto } from './loyalty.contracts.js';
import { LoyaltyPoints } from './loyalty-points.service.js';

const DAY_MS = 86_400_000;
type CouponRow = typeof coupons.$inferSelect;

@Injectable()
export class LoyaltyService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly points: LoyaltyPoints,
  ) {}

  // The ones that can be used now, first to expire first.
  async coupons(clientId: string, query: ListCouponsDto): Promise<CouponPageDto> {
    const now = this.clock.now();
    const usable = and(
      eq(coupons.clientId, clientId),
      lte(coupons.validFrom, now),
      gt(coupons.validUntil, now),
      isNull(couponRedemptions.couponId),
    );
    const unused = eq(couponRedemptions.couponId, coupons.id);
    const [rows, [counted]] = await Promise.all([
      this.db
        .select({ coupon: coupons })
        .from(coupons)
        .leftJoin(couponRedemptions, unused)
        .where(usable)
        .orderBy(asc(coupons.validUntil), asc(coupons.id))
        .offset(query.offset)
        .limit(query.limit),
      this.db
        .select({ total: count() })
        .from(coupons)
        .leftJoin(couponRedemptions, unused)
        .where(usable),
    ]);
    const items = rows.map(({ coupon }) => presentCoupon(coupon));
    return makePage(items, counted?.total ?? 0, query);
  }

  async read(clientId: string): Promise<LoyaltyDto> {
    const [points, rewards] = await Promise.all([
      this.points.balance(clientId),
      this.db
        .select()
        .from(loyaltyRewards)
        .where(this.isOffered(clientId))
        .orderBy(asc(loyaltyRewards.pointsCost), asc(loyaltyRewards.id)),
    ]);
    return {
      points,
      rewards: rewards.map((reward) => ({
        id: reward.id,
        name: reward.name,
        pointsCost: reward.pointsCost,
        validDays: reward.validDays,
        ...presentDiscount(reward),
      })),
    };
  }

  // Points become a coupon. The lock keeps two taps from spending the same points.
  async redeem(clientId: string, rewardId: string): Promise<CouponDto> {
    const coupon = await this.db.transaction(async (tx) => {
      await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, clientId))
        .for('no key update');
      const [reward] = await tx
        .select()
        .from(loyaltyRewards)
        .where(and(eq(loyaltyRewards.id, rewardId), this.isOffered(clientId)));
      if (!reward) throw new AppError('common.not_found');
      if ((await this.points.balance(clientId, tx)) < reward.pointsCost) {
        throw new AppError('loyalty.not_enough_points');
      }
      await this.points.spend(tx, clientId, reward.pointsCost);
      const validFrom = this.clock.now();
      const [created] = await tx
        .insert(coupons)
        .values({
          id: uuidv7(),
          code: randomCode(12),
          clientId,
          discountType: reward.discountType,
          discountValue: reward.discountValue,
          minAmount: reward.minAmount,
          maxDiscount: reward.maxDiscount,
          currencyCode: reward.currencyCode,
          validFrom,
          validUntil: new Date(validFrom.getTime() + reward.validDays * DAY_MS),
        })
        .returning();
      return created;
    });
    if (!coupon) throw new Error('The coupon was not saved');
    return presentCoupon(coupon);
  }

  // Active, and usable in the currency of the client's country.
  private isOffered(clientId: string) {
    const currency = this.db
      .select({ code: countries.currencyCode })
      .from(userProfiles)
      .innerJoin(countries, eq(countries.code, userProfiles.countryCode))
      .where(eq(userProfiles.userId, clientId));
    return and(
      eq(loyaltyRewards.active, true),
      or(isNull(loyaltyRewards.currencyCode), inArray(loyaltyRewards.currencyCode, currency)),
    );
  }
}

type Terms = DiscountTerms & { minAmount: number; currencyCode: string | null };

function presentDiscount(terms: Terms) {
  const isPercentage = terms.discountType === 'percentage';
  const currency = terms.currencyCode && moneySchema.shape.currency.parse(terms.currencyCode);
  const money = (amount: number | null) =>
    currency && amount !== null ? { amount, currency } : null;
  return {
    discountType: terms.discountType,
    percentOff: isPercentage ? terms.discountValue : null,
    amountOff: isPercentage ? null : money(terms.discountValue),
    minAmount: money(terms.minAmount),
    maxDiscount: money(terms.maxDiscount),
  };
}

const presentCoupon = (coupon: CouponRow): CouponDto => ({
  id: coupon.id,
  code: coupon.code,
  validFrom: coupon.validFrom.toISOString(),
  validUntil: coupon.validUntil.toISOString(),
  ...presentDiscount(coupon),
});
