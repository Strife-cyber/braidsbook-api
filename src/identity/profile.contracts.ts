import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../common/money/money.js';
import { serviceModeSchema } from '../common/shared.contracts.js';
import { placeInputSchema, placeSchema } from '../geography/place.contracts.js';
import { clientLastName, personFields, userSummary } from './registration.contracts.js';

export const profileSchema = userSummary.extend({
  avatarUrl: z.string().nullable(),
  // Null for everyone who is not a hairdresser.
  hairdresser: z
    .object({
      serviceMode: serviceModeSchema,
      travelFee: moneySchema,
      bio: z.string(),
      place: placeSchema,
    })
    .meta({ id: 'ProfileHairdresserDto' })
    .nullable(),
});

const isNotEmpty = (input: object) => Object.keys(input).length > 0;

// Fields left out stay as they are; null removes the picture.
export const updateProfileSchema = z
  .object({
    firstName: personFields.firstName,
    // Empty for a client only: checked with their role.
    lastName: clientLastName,
    phone: personFields.phone,
    language: personFields.language,
    avatarFileId: z.uuid().nullable(),
    hairdresser: z
      .object({
        serviceMode: serviceModeSchema,
        travelFee: moneySchema.refine(({ amount }) => amount >= 0, { message: 'not below zero' }),
        bio: z.string().trim().max(2000),
        place: placeInputSchema,
      })
      .partial()
      .refine(isNotEmpty, { message: 'nothing to change' })
      .meta({ id: 'UpdateProfileHairdresserDto' }),
  })
  .partial()
  .refine(isNotEmpty, { message: 'nothing to change' });

export class ProfileDto extends createZodDto(profileSchema) {}
export class UpdateProfileDto extends createZodDto(updateProfileSchema) {}
export type HairdresserChanges = NonNullable<z.infer<typeof updateProfileSchema>['hairdresser']>;
