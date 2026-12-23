import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { openingHourSchema } from '../availability/hours.contracts.js';
import { memberStatusSchema, salonStatusSchema } from '../common/shared.contracts.js';
import { placeInputSchema, placeSchema } from '../geography/place.contracts.js';
import { staffRoleSchema } from './staff-roles.js';

export const mySalonSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  phone: z.string(),
  email: z.string(),
  status: salonStatusSchema,
  logoUrl: z.string().nullable(),
  coverUrl: z.string().nullable(),
  place: placeSchema,
  openingHours: z.array(openingHourSchema),
  // What the caller is in this salon; the owner has no member role.
  access: z
    .object({
      isOwner: z.boolean(),
      role: staffRoleSchema.nullable(),
      memberStatus: memberStatusSchema.nullable(),
    })
    .meta({ id: 'SalonAccessDto' }),
});

// Fields left out stay as they are; null removes a picture.
export const updateSalonSchema = z
  .object({
    name: z.string().trim().min(1).max(150),
    description: z.string().trim().max(2000),
    phone: z
      .string()
      .trim()
      .regex(/^\+[1-9]\d{6,14}$/, 'E.164 phone number'),
    email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
    place: placeInputSchema,
    logoFileId: z.uuid().nullable(),
    coverFileId: z.uuid().nullable(),
  })
  .partial()
  .refine((input) => Object.keys(input).length > 0, { message: 'nothing to change' });

export class MySalonDto extends createZodDto(mySalonSchema) {}
export class UpdateSalonDto extends createZodDto(updateSalonSchema) {}
