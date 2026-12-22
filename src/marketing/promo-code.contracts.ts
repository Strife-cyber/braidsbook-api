import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../common/money/money.js';

export class CheckPromoCodeDto extends createZodDto(
  z.object({
    promoCode: z.string().trim().min(1).max(64),
    // Service and travel, before any discount.
    total: moneySchema.extend({ amount: z.number().int().min(0) }),
    salonId: z.uuid().optional(),
  }),
) {}
export class PromoCodeCheckDto extends createZodDto(
  z.object({ discount: moneySchema, total: moneySchema }),
) {}
