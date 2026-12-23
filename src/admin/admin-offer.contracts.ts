import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../common/money/money.js';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { namedRefSchema, personNameSchema } from '../common/shared.contracts.js';
import { checkDiscount, discountInputFields, discountSchema } from '../marketing/discount-terms.js';
import { planSchema } from '../subscriptions/plan.contracts.js';

const total = z.number().int();
const instant = z.iso.datetime({ offset: true });

// Every change sends the whole object: a discount only makes sense with all its parts.
const promoCodeFields = z.object({
  name: z.string().trim().min(1).max(100),
  ...discountInputFields,
  // Null: in every salon and with every hairdresser.
  salonId: z.uuid().nullable().default(null),
  // Null: no limit. A client uses a code once in any case.
  maxUses: z.number().int().min(1).max(1_000_000).nullable().default(null),
  validFrom: instant.optional(),
  validUntil: instant.nullable().default(null),
  active: z.boolean().default(true),
});
type Dates = { validFrom?: string | undefined; validUntil: string | null };
const hasOrderedDates = ({ validFrom, validUntil }: Dates) =>
  !validFrom || !validUntil || new Date(validFrom) < new Date(validUntil);
const wrongDates = { path: ['validUntil'], message: 'after the start' };

export const adminPromoCodeSchema = discountSchema
  .extend({
    id: z.uuid(),
    code: z.string(),
    name: z.string(),
    salon: namedRefSchema.nullable(),
    maxUses: total.nullable(),
    uses: total,
    validFrom: z.iso.datetime(),
    validUntil: z.iso.datetime().nullable(),
    active: z.boolean(),
  })
  .meta({ id: 'AdminPromoCodeDto' });

const promoCodeUseSchema = z
  .object({
    reservationId: z.uuid(),
    client: personNameSchema,
    discount: moneySchema,
    // When the booking was made.
    bookedAt: z.iso.datetime(),
  })
  .meta({ id: 'PromoCodeUseDto' });

const rewardFields = z.object({
  name: z.string().trim().min(1).max(100),
  pointsCost: z.number().int().min(1).max(1_000_000),
  validDays: z.number().int().min(1).max(3650),
  ...discountInputFields,
  active: z.boolean().default(true),
});

export const adminRewardSchema = discountSchema
  .extend({
    id: z.uuid(),
    name: z.string(),
    pointsCost: total,
    validDays: total,
    active: z.boolean(),
  })
  .meta({ id: 'AdminRewardDto' });

const max = z.number().int().min(0).max(1_000_000).nullable().default(null);
const planFields = z.object({
  price: moneySchema.refine(({ amount }) => amount >= 0, { message: 'not below zero' }),
  // Null: no limit.
  limits: z
    .object({ monthlyReservations: max, services: max, photos: max, teamMembers: max })
    .meta({ id: 'PlanLimitsInputDto' }),
  stripePriceId: z.string().trim().min(1).max(200).nullable().default(null),
  active: z.boolean().default(true),
});

export const adminPlanSchema = planSchema
  .extend({
    stripePriceId: z.string().nullable(),
    active: z.boolean(),
    // Subscriptions that are not cancelled.
    subscribers: total,
  })
  .meta({ id: 'AdminPlanDto' });

export class ListPromoCodesDto extends createZodDto(
  paginationQuerySchema.extend({
    search: z.string().trim().min(1).max(100).optional(),
    active: z.stringbool().optional(),
    salonId: z.uuid().optional(),
  }),
) {}
export class CreatePromoCodeDto extends createZodDto(
  promoCodeFields
    .extend({
      code: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z0-9_-]{3,50}$/, '3 to 50 letters, digits, - or _'),
    })
    .superRefine(checkDiscount)
    .refine(hasOrderedDates, wrongDates),
) {}
export class UpdatePromoCodeDto extends createZodDto(
  promoCodeFields.superRefine(checkDiscount).refine(hasOrderedDates, wrongDates),
) {}
export class PromoCodeParamsDto extends createZodDto(z.object({ promoCodeId: z.uuid() })) {}
export class AdminPromoCodeDto extends createZodDto(adminPromoCodeSchema) {}
export class AdminPromoCodePageDto extends createZodDto(pageSchema(adminPromoCodeSchema)) {}
export class PromoCodeUseQueryDto extends createZodDto(paginationQuerySchema) {}
export class PromoCodeUsePageDto extends createZodDto(pageSchema(promoCodeUseSchema)) {}

export class SaveRewardDto extends createZodDto(rewardFields.superRefine(checkDiscount)) {}
export class AdminRewardParamsDto extends createZodDto(z.object({ rewardId: z.uuid() })) {}
export class AdminRewardDto extends createZodDto(adminRewardSchema) {}
export class AdminRewardListDto extends createZodDto(z.array(adminRewardSchema)) {}

export class CreatePlanDto extends createZodDto(
  planFields.extend({
    code: z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9_]{1,49}$/, 'small letters, digits or _'),
  }),
) {}
export class UpdatePlanDto extends createZodDto(planFields) {}
export class PlanParamsDto extends createZodDto(z.object({ planId: z.uuid() })) {}
export class AdminPlanDto extends createZodDto(adminPlanSchema) {}
export class AdminPlanListDto extends createZodDto(z.array(adminPlanSchema)) {}
