import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { adminLevelSchema, appRoleSchema } from '../auth/roles.js';
import { weeklyHoursSchema } from '../availability/hours.contracts.js';
import { moneyFrom } from '../common/money/money.js';
import { languageSchema, serviceModeSchema } from '../common/shared.contracts.js';
import { placeInputSchema } from '../geography/place.contracts.js';

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const password = z.string().min(8).max(128);
const name = z.string().trim().min(1).max(100);
// Some clients go by one name.
export const clientLastName = z.string().trim().max(100);
const phone = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{6,14}$/, 'E.164 phone number');
// Typed from a mail: small letters, spaces and dashes are fine.
export const invitationCodeSchema = z
  .string()
  .max(40)
  .transform((value) => value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
const countryCode = z
  .string()
  .length(2)
  .transform((value) => value.toUpperCase());

// Someone's details, also when another person fills them in.
export const personFields = {
  email,
  firstName: name,
  lastName: name,
  phone,
  countryCode,
  language: languageSchema,
};
// Nobody needs a phone number: calls go through the app.
const optionalPhone = phone.optional();
const person = { ...personFields, phone: optionalPhone, password };

// A client only needs an email and a password. The app asks the name right after.
export const registerClientSchema = z.object({
  email,
  password,
  // Left out, the email says it until they do.
  firstName: name.optional(),
  lastName: clientLastName.default(''),
  countryCode,
  language: languageSchema,
  referralCode: z.string().trim().toUpperCase().max(32).optional(),
});

const starterServices = z
  .array(
    z
      .object({
        hairstyleId: z.uuid(),
        price: moneyFrom(0),
        durationMinutes: z.number().int().min(5).max(1440),
      })
      .meta({ id: 'ServiceInputDto' }),
  )
  .max(50)
  .refine((list) => new Set(list.map((s) => s.hairstyleId)).size === list.length, {
    message: 'each hairstyle can appear once',
  })
  .default([]);

export const registerHairdresserSchema = z.object({
  ...person,
  serviceMode: serviceModeSchema,
  travelFee: moneyFrom(0).optional(),
  bio: z.string().trim().max(2000).default(''),
  place: placeInputSchema,
  weeklyHours: weeklyHoursSchema.default([]),
  services: starterServices,
});

export const registerSalonOwnerSchema = z.object({
  ...person,
  salon: z
    .object({
      name: z.string().trim().min(1).max(150),
      description: z.string().trim().max(2000).default(''),
      phone: optionalPhone,
      // Clients see it. Left out, the salon shows none.
      email: email.optional(),
      place: placeInputSchema,
      openingHours: weeklyHoursSchema.default([]),
      services: starterServices,
    })
    .meta({ id: 'SalonInputDto' }),
});

// The email, the country and the place come from the invitation.
export const registerTeamMemberSchema = z.object({
  code: invitationCodeSchema,
  firstName: name,
  lastName: name,
  password,
  language: languageSchema,
});

export const userSummary = z
  .object({
    id: z.uuid(),
    email: z.string(),
    firstName: z.string(),
    // Empty for someone who goes by one name.
    lastName: z.string(),
    phone: z.string().nullable(),
    countryCode: z.string(),
    language: languageSchema,
    // Null for a staff account.
    role: appRoleSchema.nullable(),
    adminLevel: adminLevelSchema.nullable(),
    emailVerified: z.boolean(),
  })
  .meta({ id: 'UserDto' });

export const registrationResponseSchema = z.object({
  user: userSummary,
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number().int(),
});

export class RegisterClientDto extends createZodDto(registerClientSchema) {}
export class RegisterHairdresserDto extends createZodDto(registerHairdresserSchema) {}
export class RegisterSalonOwnerDto extends createZodDto(registerSalonOwnerSchema) {}
export class RegisterTeamMemberDto extends createZodDto(registerTeamMemberSchema) {}

export type RegisterClient = z.infer<typeof registerClientSchema>;
export type RegisterHairdresser = z.infer<typeof registerHairdresserSchema>;
export type RegisterSalonOwner = z.infer<typeof registerSalonOwnerSchema>;
export type RegistrationResponse = z.infer<typeof registrationResponseSchema>;
