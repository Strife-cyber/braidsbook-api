import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { ROLE_NAMES } from '../auth/roles.js';
import { moneySchema } from '../common/money/money.js';
import { placeInputSchema } from '../geography/place.contracts.js';

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const password = z.string().min(8).max(128);
const name = z.string().trim().min(1).max(100);
const phone = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{6,14}$/, 'E.164 phone number');
const countryCode = z
  .string()
  .length(2)
  .transform((value) => value.toUpperCase());
const language = z.enum(['fr', 'en']);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM');

const person = {
  email,
  password,
  firstName: name,
  lastName: name,
  phone,
  countryCode,
  language,
};

export const weeklyHourSchema = z
  .object({
    weekday: z.enum(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']),
    startTime: time,
    endTime: time,
  })
  .refine((hour) => hour.endTime > hour.startTime, { message: 'endTime must be after startTime' });

export const registerClientSchema = z.object({
  ...person,
  referralCode: z.string().trim().toUpperCase().max(32).optional(),
});

export const registerHairdresserSchema = z.object({
  ...person,
  serviceMode: z.enum(['client_home', 'pro_place', 'both']),
  travelFee: moneySchema.optional(),
  bio: z.string().trim().max(2000).default(''),
  place: placeInputSchema,
  weeklyHours: z.array(weeklyHourSchema).max(21).default([]),
  services: z
    .array(
      z.object({
        hairstyleId: z.uuid(),
        price: moneySchema,
        durationMinutes: z.number().int().min(5).max(1440),
      }),
    )
    .max(50)
    .refine((list) => new Set(list.map((s) => s.hairstyleId)).size === list.length, {
      message: 'each hairstyle can appear once',
    })
    .default([]),
});

export const registerSalonOwnerSchema = z.object({
  ...person,
  salon: z.object({
    name: z.string().trim().min(1).max(150),
    description: z.string().trim().max(2000).default(''),
    phone,
    email,
    place: placeInputSchema,
    openingHours: z.array(weeklyHourSchema).max(21).default([]),
  }),
});

const userSummary = z.object({
  id: z.uuid(),
  email: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  phone: z.string(),
  countryCode: z.string(),
  language,
  role: z.enum(ROLE_NAMES),
  emailVerified: z.boolean(),
});

export const registrationResponseSchema = z.object({
  user: userSummary,
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number().int(),
});

export class RegisterClientDto extends createZodDto(registerClientSchema) {}
export class RegisterHairdresserDto extends createZodDto(registerHairdresserSchema) {}
export class RegisterSalonOwnerDto extends createZodDto(registerSalonOwnerSchema) {}
export class RegistrationResponseDto extends createZodDto(registrationResponseSchema) {}

export type RegisterClient = z.infer<typeof registerClientSchema>;
export type RegisterHairdresser = z.infer<typeof registerHairdresserSchema>;
export type RegisterSalonOwner = z.infer<typeof registerSalonOwnerSchema>;
export type RegistrationResponse = z.infer<typeof registrationResponseSchema>;
