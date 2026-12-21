import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const code = z
  .string()
  .trim()
  .regex(/^\d{6}$/, '6 digits');

export const verifyEmailSchema = z.object({ code });
export const passwordResetRequestSchema = z.object({ email });
export const passwordResetConfirmSchema = z.object({
  email,
  code,
  newPassword: z.string().min(8).max(128),
});
export const verificationStatusSchema = z.object({ emailVerified: z.boolean() });

export class VerifyEmailDto extends createZodDto(verifyEmailSchema) {}
export class PasswordResetRequestDto extends createZodDto(passwordResetRequestSchema) {}
export class PasswordResetConfirmDto extends createZodDto(passwordResetConfirmSchema) {}
export class VerificationStatusDto extends createZodDto(verificationStatusSchema) {}
