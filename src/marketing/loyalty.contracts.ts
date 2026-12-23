import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { discountSchema } from './discount-terms.js';

export const couponSchema = discountSchema
  .extend({
    id: z.uuid(),
    code: z.string(),
    validFrom: z.iso.datetime(),
    validUntil: z.iso.datetime(),
  })
  .meta({ id: 'CouponDto' });

export const loyaltySchema = z.object({
  points: z.number().int(),
  rewards: z.array(
    discountSchema
      .extend({
        id: z.uuid(),
        name: z.string(),
        pointsCost: z.number().int(),
        validDays: z.number().int(),
      })
      .meta({ id: 'RewardDto' }),
  ),
});

export class ListCouponsDto extends createZodDto(paginationQuerySchema) {}
export class CouponDto extends createZodDto(couponSchema) {}
export class CouponPageDto extends createZodDto(pageSchema(couponSchema)) {}
export class LoyaltyDto extends createZodDto(loyaltySchema) {}
export class RewardParamsDto extends createZodDto(z.object({ rewardId: z.uuid() })) {}
