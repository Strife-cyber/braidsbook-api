import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { registrationResponseSchema } from './registration.contracts.js';

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  // No length rule here: accounts created under older rules must still sign in.
  password: z.string().min(1).max(256),
});

export const authResponseSchema = registrationResponseSchema;

export class LoginDto extends createZodDto(loginSchema) {}
export class AuthResponseDto extends createZodDto(authResponseSchema) {}

export type Login = z.infer<typeof loginSchema>;
