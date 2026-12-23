import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../common/money/money.js';

const amount = z.number().int();
// Null: no limit.
const max = amount.nullable();

export const planSchema = z
  .object({
    id: z.uuid(),
    code: z.string(),
    // Per month.
    price: moneySchema,
    limits: z
      .object({ monthlyReservations: max, services: max, photos: max, teamMembers: max })
      .meta({ id: 'PlanLimitsDto' }),
  })
  .meta({ id: 'PlanDto' });

const usage = z.object({ used: amount, max, remaining: max }).meta({ id: 'UsageDto' });

export const planUsageSchema = z.object({
  plan: z.string(),
  isPaid: z.boolean(),
  // Null where it does not apply: bookings are counted per hairdresser, a team per salon.
  limits: z
    .object({
      monthlyReservations: usage
        .extend({ resetsAt: z.iso.datetime() })
        .meta({ id: 'MonthlyUsageDto' })
        .nullable(),
      services: usage,
      photos: usage,
      teamMembers: usage.nullable(),
    })
    .meta({ id: 'PlanUsageLimitsDto' }),
});

export type Usage = z.infer<typeof usage>;
export class PlanListDto extends createZodDto(z.array(planSchema)) {}
export class PlanUsageDto extends createZodDto(planUsageSchema) {}
