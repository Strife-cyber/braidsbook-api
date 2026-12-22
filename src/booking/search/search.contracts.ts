import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../../common/money/money.js';
import { bookingMode, offerStatus, searchOutcome } from '../../db/schema/index.js';
import { placeSchema } from '../../geography/place.contracts.js';
import { ratingSchema } from '../../professionals/hairdresser.contracts.js';

const termsSchema = z.object({
  durationMinutes: z.number().int(),
  distanceKm: z.number(),
  price: moneySchema,
  travelFee: moneySchema,
  total: moneySchema,
});

// What the client sees: how the search goes, and only the hairdressers who said yes.
export const reservationSearchSchema = z.object({
  reservationId: z.uuid(),
  isOpen: z.boolean(),
  startedAt: z.iso.datetime(),
  searchUntil: z.iso.datetime(),
  outcome: z.enum(searchOutcome.enumValues).nullable(),
  askedCount: z.number().int(),
  newReservationId: z.uuid().nullable(),
  offers: z.array(
    termsSchema.extend({
      hairdresser: z.object({
        id: z.uuid(),
        firstName: z.string(),
        lastName: z.string(),
        avatarUrl: z.string().nullable(),
        rating: ratingSchema,
      }),
      place: placeSchema,
    }),
  ),
});

// What an invited hairdresser sees. The client's address and family name come once they are chosen.
export const searchOfferSchema = termsSchema.extend({
  reservationId: z.uuid(),
  status: z.enum(offerStatus.enumValues),
  answerBefore: z.iso.datetime(),
  startsAt: z.iso.datetime(),
  timezone: z.string(),
  mode: z.enum(bookingMode.enumValues),
  hairstyle: z.object({ id: z.uuid(), name: z.string(), images: z.array(z.string()) }),
  client: z.object({ firstName: z.string(), avatarUrl: z.string().nullable() }),
});

export class ReservationSearchDto extends createZodDto(reservationSearchSchema) {}
export class SearchOfferListDto extends createZodDto(z.array(searchOfferSchema)) {}
export class ChooseOfferDto extends createZodDto(z.object({ hairdresserId: z.uuid() })) {}
