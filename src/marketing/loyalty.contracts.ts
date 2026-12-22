import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../common/money/money.js';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { discountType } from '../db/schema/index.js';

// A percentage has `percentOff`, a fixed discount has `amountOff`. Amounts only work for bookings
// in their currency; without any, the discount works everywhere.
const discountSchema = z.object({
  discountType: z.enum(discountType.enumValues),
  percentOff: z.number().int().nullable(),
  amountOff: moneySchema.nullable(),
  minAmount: moneySchema.nullable(),
  maxDiscount: moneySchema.nullable(),
});

export const couponSchema = discountSchema.extend({
  id: z.uuid(),
  code: z.string(),
  validFrom: z.iso.datetime(),
  validUntil: z.iso.datetime(),
});

export const loyaltySchema = z.object({
  points: z.number().int(),
  rewards: z.array(
    discountSchema.extend({
      id: z.uuid(),
      name: z.string(),
      pointsCost: z.number().int(),
      validDays: z.number().int(),
    }),
  ),
});

export class ListCouponsDto extends createZodDto(paginationQuerySchema) {}
export class CouponDto extends createZodDto(couponSchema) {}
export class CouponPageDto extends createZodDto(pageSchema(couponSchema)) {}
export class LoyaltyDto extends createZodDto(loyaltySchema) {}
export class RewardParamsDto extends createZodDto(z.object({ rewardId: z.uuid() })) {}
