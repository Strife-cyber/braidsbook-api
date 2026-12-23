import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../../common/money/money.js';
import {
  bookingModeSchema,
  hairstyleSummarySchema,
  personSchema,
  ratingSchema,
} from '../../common/shared.contracts.js';
import { offerStatus, searchOutcome } from '../../db/schema/index.js';
import { placeSchema } from '../../geography/place.contracts.js';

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
  outcome: z.enum(searchOutcome.enumValues).meta({ id: 'SearchOutcome' }).nullable(),
  askedCount: z.number().int(),
  newReservationId: z.uuid().nullable(),
  offers: z.array(
    termsSchema
      .extend({
        hairdresser: personSchema.extend({ rating: ratingSchema }).meta({ id: 'RatedPersonDto' }),
        place: placeSchema,
      })
      .meta({ id: 'AcceptedOfferDto' }),
  ),
});

// What an invited hairdresser sees. The client's address and family name come once they are chosen.
export const searchOfferSchema = termsSchema
  .extend({
    reservationId: z.uuid(),
    status: z.enum(offerStatus.enumValues).meta({ id: 'OfferStatus' }),
    answerBefore: z.iso.datetime(),
    startsAt: z.iso.datetime(),
    timezone: z.string(),
    mode: bookingModeSchema,
    hairstyle: hairstyleSummarySchema,
    client: z
      .object({ firstName: z.string(), avatarUrl: z.string().nullable() })
      .meta({ id: 'OfferClientDto' }),
  })
  .meta({ id: 'SearchOfferDto' });

export class ReservationSearchDto extends createZodDto(reservationSearchSchema) {}
export class SearchOfferListDto extends createZodDto(z.array(searchOfferSchema)) {}
export class ChooseOfferDto extends createZodDto(z.object({ hairdresserId: z.uuid() })) {}
