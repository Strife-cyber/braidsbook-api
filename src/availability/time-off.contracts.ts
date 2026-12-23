import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { personSchema } from '../common/shared.contracts.js';
import { timeOffStatus, timeOffType } from '../db/schema/index.js';

const MAX_DAYS = 366;
const typeSchema = z.enum(timeOffType.enumValues).meta({ id: 'TimeOffType' });
const statusSchema = z.enum(timeOffStatus.enumValues).meta({ id: 'TimeOffStatus' });

export const requestTimeOffSchema = z
  .object({
    type: typeSchema,
    // Both included.
    fromDate: z.iso.date(),
    toDate: z.iso.date(),
    reason: z.string().trim().max(500).default(''),
  })
  .refine((input) => input.fromDate <= input.toDate, {
    path: ['toDate'],
    message: 'toDate is before fromDate',
  })
  .refine(
    ({ fromDate, toDate }) => Date.parse(toDate) - Date.parse(fromDate) < MAX_DAYS * 86_400_000,
    { path: ['toDate'], message: `at most ${MAX_DAYS} days` },
  );

export const timeOffSchema = z
  .object({
    id: z.uuid(),
    hairdresser: personSchema,
    type: typeSchema,
    fromDate: z.iso.date(),
    toDate: z.iso.date(),
    reason: z.string(),
    status: statusSchema,
    // Bookings to come on those days. Approving does not cancel them.
    conflictingReservations: z.number().int(),
  })
  .meta({ id: 'TimeOffDto' });

const status = statusSchema.optional();

export class RequestTimeOffDto extends createZodDto(requestTimeOffSchema) {}
export class AnswerTimeOffDto extends createZodDto(
  z.object({ reason: z.string().trim().max(500).default('') }),
) {}
export class TimeOffDto extends createZodDto(timeOffSchema) {}
export class TimeOffPageDto extends createZodDto(pageSchema(timeOffSchema)) {}
export class MyTimeOffQueryDto extends createZodDto(paginationQuerySchema.extend({ status })) {}
export class SalonTimeOffQueryDto extends createZodDto(
  paginationQuerySchema.extend({
    status,
    hairdresserId: z.uuid().optional(),
    // Whatever touches these dates.
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  }),
) {}
export class MyTimeOffParamsDto extends createZodDto(z.object({ timeOffId: z.uuid() })) {}
export class SalonTimeOffParamsDto extends createZodDto(
  z.object({ salonId: z.uuid(), timeOffId: z.uuid() }),
) {}
