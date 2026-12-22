import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class ReferralDto extends createZodDto(
  z.object({
    code: z.string(),
    // People who registered with the code, and those of them who completed a booking.
    referredCount: z.number().int(),
    rewardedCount: z.number().int(),
  }),
) {}
export class ReferralCodeParamsDto extends createZodDto(
  z.object({ code: z.string().trim().toUpperCase().min(1).max(32) }),
) {}
export class ReferralCodeDto extends createZodDto(z.object({ isValid: z.boolean() })) {}
