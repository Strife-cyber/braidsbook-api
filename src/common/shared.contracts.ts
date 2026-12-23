import { z } from 'zod';
import {
  bookingMode,
  hairstyleType,
  language,
  memberStatus,
  reservationStatus,
  salonStatus,
  serviceMode,
} from '../db/schema/index.js';

// `id` is the name in openapi.json and in the generated app client. Every object and enum of a
// contract has one; test/openapi.test.ts checks it. Objects end in Dto, enums do not.

export const languageSchema = z.enum(language.enumValues).meta({ id: 'Language' });
export const bookingModeSchema = z.enum(bookingMode.enumValues).meta({ id: 'BookingMode' });
export const serviceModeSchema = z.enum(serviceMode.enumValues).meta({ id: 'ServiceMode' });
export const hairstyleTypeSchema = z.enum(hairstyleType.enumValues).meta({ id: 'HairstyleType' });
export const memberStatusSchema = z.enum(memberStatus.enumValues).meta({ id: 'MemberStatus' });
export const salonStatusSchema = z.enum(salonStatus.enumValues).meta({ id: 'SalonStatus' });
export const reservationStatusSchema = z
  .enum(reservationStatus.enumValues)
  .meta({ id: 'ReservationStatus' });
export const mediaKindSchema = z.enum(['image', 'video']).meta({ id: 'MediaKind' });
export const sortOrderSchema = z.enum(['asc', 'desc']).meta({ id: 'SortOrder' });

export const personSchema = z
  .object({
    id: z.uuid(),
    firstName: z.string(),
    lastName: z.string(),
    avatarUrl: z.string().nullable(),
  })
  .meta({ id: 'PersonDto' });
export const personNameSchema = personSchema
  .omit({ avatarUrl: true })
  .meta({ id: 'PersonNameDto' });
export const contactPersonSchema = personSchema
  .extend({ phone: z.string().nullable() })
  .meta({ id: 'ContactPersonDto' });

export const ratingSchema = z
  .object({ average: z.number().nullable(), count: z.number().int() })
  .meta({ id: 'RatingDto' });

export const namedRefSchema = z
  .object({ id: z.uuid(), name: z.string() })
  .meta({ id: 'NamedRefDto' });
export const imageSchema = z.object({ id: z.uuid(), url: z.string() }).meta({ id: 'ImageDto' });
export const hairstyleSummarySchema = z
  .object({ id: z.uuid(), name: z.string(), images: z.array(z.string()) })
  .meta({ id: 'HairstyleSummaryDto' });
