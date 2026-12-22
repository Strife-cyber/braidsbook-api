import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { memberStatus } from '../db/schema/index.js';
import { personFields } from '../identity/registration.contracts.js';
import { ratingSchema } from '../professionals/hairdresser.contracts.js';
import { STAFF_ROLES } from '../professionals/staff-roles.js';

export const listTeamSchema = paginationQuerySchema.extend({
  status: z.enum(memberStatus.enumValues).optional(),
  role: z.enum(STAFF_ROLES).optional(),
  search: z.string().trim().max(100).optional(),
});

export const teamMemberSchema = z.object({
  hairdresserId: z.uuid(),
  firstName: z.string(),
  lastName: z.string(),
  avatarUrl: z.string().nullable(),
  role: z.enum(STAFF_ROLES),
  status: z.enum(memberStatus.enumValues),
  joinedAt: z.iso.datetime(),
  rating: ratingSchema,
  specialties: z.array(z.string()),
  // For the owner and the member themself; null for the rest of the team.
  contact: z.object({ email: z.string(), phone: z.string() }).nullable(),
  // Bookings at this salon.
  reservations: z
    .object({
      completed: z.number().int(),
      noShow: z.number().int(),
      upcoming: z.number().int(),
    })
    .nullable(),
});

export const changeRoleSchema = z.object({
  role: z.enum(STAFF_ROLES),
  reason: z.string().trim().min(1).max(500),
});

export const createEmployeeSchema = z.object({
  firstName: personFields.firstName,
  lastName: personFields.lastName,
  email: personFields.email,
  phone: personFields.phone,
  // The owner's language when left out.
  language: personFields.language.optional(),
  role: z.enum(STAFF_ROLES).default('junior_stylist'),
});

export const departureSchema = z.object({ cancelledReservations: z.number().int() });

export class ListTeamDto extends createZodDto(listTeamSchema) {}
export class TeamMemberDto extends createZodDto(teamMemberSchema) {}
export class TeamPageDto extends createZodDto(pageSchema(teamMemberSchema)) {}
export class ChangeRoleDto extends createZodDto(changeRoleSchema) {}
export class CreateEmployeeDto extends createZodDto(createEmployeeSchema) {}
export class DepartureDto extends createZodDto(departureSchema) {}
export class TeamMemberParamsDto extends createZodDto(
  z.object({ salonId: z.uuid(), hairdresserId: z.uuid() }),
) {}
