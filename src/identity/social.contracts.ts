import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  registerClientSchema,
  registerHairdresserSchema,
  registerSalonOwnerSchema,
} from './registration.contracts.js';

const idToken = z.string().min(20).max(4096);
const noAccount = { email: true, password: true } as const;

export const socialLoginSchema = z.object({ idToken });
export const socialRegisterClientSchema = registerClientSchema.omit(noAccount).extend({ idToken });
export const socialRegisterHairdresserSchema = registerHairdresserSchema
  .omit(noAccount)
  .extend({ idToken });
export const socialRegisterSalonOwnerSchema = registerSalonOwnerSchema
  .omit(noAccount)
  .extend({ idToken });

export class SocialLoginDto extends createZodDto(socialLoginSchema) {}
export class SocialRegisterClientDto extends createZodDto(socialRegisterClientSchema) {}
export class SocialRegisterHairdresserDto extends createZodDto(socialRegisterHairdresserSchema) {}
export class SocialRegisterSalonOwnerDto extends createZodDto(socialRegisterSalonOwnerSchema) {}
