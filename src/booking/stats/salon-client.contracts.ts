import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../../common/money/money.js';
import { pageSchema, paginationQuerySchema } from '../../common/pagination/pagination.js';
import { namedRefSchema, personNameSchema } from '../../common/shared.contracts.js';
import { SalonParamsDto } from '../../professionals/salon.contracts.js';

const total = z.number().int();
const visitDate = z.iso.datetime().nullable();

// Someone who booked in the salon. Everything is about this salon only, never their other bookings.
export const salonClientSchema = z
  .object({
    id: z.uuid(),
    firstName: z.string(),
    lastName: z.string(),
    avatarUrl: z.string().nullable(),
    phone: z.string().nullable(),
    // Appointments that took place.
    visits: total,
    totalSpent: moneySchema,
    firstVisitAt: visitDate,
    lastVisitAt: visitDate,
    // Those the client cancelled, not the salon or the system.
    cancellations: total,
    noShows: total,
  })
  .meta({ id: 'SalonClientDto' });

export const salonClientDetailSchema = salonClientSchema.extend({
  // Who and what they come for most often; null before the first visit.
  favoriteHairdresser: personNameSchema.nullable(),
  favoriteHairstyle: namedRefSchema.nullable(),
});

export const CLIENT_SORTS = ['lastVisit', 'visits', 'totalSpent'] as const;

export class SalonClientQueryDto extends createZodDto(
  paginationQuerySchema.extend({
    search: z.string().trim().min(1).max(100).optional(),
    // Highest or latest first.
    sort: z.enum(CLIENT_SORTS).meta({ id: 'SalonClientSort' }).default('lastVisit'),
  }),
) {}
export class SalonClientParamsDto extends createZodDto(
  SalonParamsDto.schema.extend({ clientId: z.uuid() }),
) {}
export class SalonClientPageDto extends createZodDto(pageSchema(salonClientSchema)) {}
export class SalonClientDetailDto extends createZodDto(salonClientDetailSchema) {}
export type SalonClient = z.infer<typeof salonClientSchema>;
