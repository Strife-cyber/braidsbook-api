import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../common/money/money.js';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import {
  bookingModeSchema,
  contactPersonSchema,
  hairstyleSummarySchema,
  namedRefSchema,
  reservationStatusSchema,
  sortOrderSchema,
} from '../common/shared.contracts.js';
import { placeSchema } from '../geography/place.contracts.js';

const codeSchema = z.string().trim().min(1).max(50);

export const createReservationSchema = z
  .object({
    hairstyleId: z.uuid(),
    // The person, or only the salon: it then gives the booking to whoever is free.
    hairdresserId: z.uuid().optional(),
    salonId: z.uuid().optional(),
    startsAt: z.iso.datetime({ offset: true }),
    // A home visit goes to the client's saved home (`/me/home`).
    mode: bookingModeSchema,
    couponCode: codeSchema.optional(),
    promoCode: codeSchema.optional(),
  })
  .refine((body) => body.hairdresserId || body.salonId, {
    path: ['hairdresserId'],
    message: 'a hairdresser or a salon is needed',
  })
  .refine((body) => !(body.couponCode && body.promoCode), {
    path: ['promoCode'],
    message: 'a coupon and a promo code cannot be combined',
  });

export const reservationSchema = z
  .object({
    id: z.uuid(),
    status: reservationStatusSchema,
    startsAt: z.iso.datetime(),
    durationMinutes: z.number().int(),
    mode: bookingModeSchema,
    place: placeSchema,
    hairstyle: hairstyleSummarySchema,
    price: moneySchema,
    travelFee: moneySchema,
    discount: moneySchema,
    total: moneySchema,
    client: contactPersonSchema,
    hairdresser: contactPersonSchema,
    salon: namedRefSchema.nullable(),
    conversationId: z.uuid().nullable(),
    proposal: z
      .object({ startsAt: z.iso.datetime(), reason: z.string() })
      .meta({ id: 'ReservationProposalDto' })
      .nullable(),
    cancellation: z
      .object({
        by: z.enum(['client', 'hairdresser', 'other', 'system']).meta({ id: 'CancelledBy' }),
        reason: z.string(),
        cancelledAt: z.iso.datetime(),
      })
      .meta({ id: 'ReservationCancellationDto' })
      .nullable(),
    isReviewed: z.boolean(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'ReservationDto' });

const instant = z.iso.datetime({ offset: true });
export const listReservationsSchema = paginationQuerySchema.extend({
  // One or more, separated by commas.
  status: z
    .string()
    .transform((value) => value.split(','))
    .pipe(z.array(reservationStatusSchema).min(1))
    .optional(),
  // Appointments from `from` until just before `to`.
  from: instant.optional(),
  to: instant.optional(),
  order: sortOrderSchema.default('desc'),
});

export class CancelReservationDto extends createZodDto(
  z.object({ reason: z.string().trim().max(500).default('') }),
) {}
export class ProposeTimeDto extends createZodDto(
  z.object({ startsAt: instant, reason: z.string().trim().min(1).max(500) }),
) {}
export class ListReservationsDto extends createZodDto(listReservationsSchema) {}
const listSalonReservationsSchema = listReservationsSchema.extend({
  hairdresserId: z.uuid().optional(),
  clientId: z.uuid().optional(),
});
export class ListSalonReservationsDto extends createZodDto(listSalonReservationsSchema) {}
export class ListAllReservationsDto extends createZodDto(
  listSalonReservationsSchema.extend({ salonId: z.uuid().optional() }),
) {}
export class ReservationParamsDto extends createZodDto(z.object({ reservationId: z.uuid() })) {}
export class ReservationPageDto extends createZodDto(pageSchema(reservationSchema)) {}
export class CreateReservationDto extends createZodDto(createReservationSchema) {}
export class ReservationDto extends createZodDto(reservationSchema) {}
export type Reservation = z.infer<typeof reservationSchema>;
