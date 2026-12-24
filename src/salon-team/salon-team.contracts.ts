import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { memberStatusSchema, ratingSchema } from '../common/shared.contracts.js';
import { personFields } from '../identity/registration.contracts.js';
import { staffRoleSchema } from '../professionals/staff-roles.js';

export const listTeamSchema = paginationQuerySchema.extend({
  status: memberStatusSchema.optional(),
  role: staffRoleSchema.optional(),
  search: z.string().trim().max(100).optional(),
});

export const teamMemberSchema = z
  .object({
    hairdresserId: z.uuid(),
    firstName: z.string(),
    lastName: z.string(),
    avatarUrl: z.string().nullable(),
    role: staffRoleSchema,
    status: memberStatusSchema,
    joinedAt: z.iso.datetime(),
    rating: ratingSchema,
    specialties: z.array(z.string()),
    // For the owner and the member themself; null for the rest of the team.
    contact: z
      .object({ email: z.string(), phone: z.string().nullable() })
      .meta({ id: 'MemberContactDto' })
      .nullable(),
    // Bookings at this salon.
    reservations: z
      .object({
        completed: z.number().int(),
        noShow: z.number().int(),
        upcoming: z.number().int(),
      })
      .meta({ id: 'MemberReservationsDto' })
      .nullable(),
  })
  .meta({ id: 'TeamMemberDto' });

export const changeRoleSchema = z.object({
  role: staffRoleSchema,
  reason: z.string().trim().min(1).max(500),
});

export const createEmployeeSchema = z.object({
  firstName: personFields.firstName,
  lastName: personFields.lastName,
  email: personFields.email,
  phone: personFields.phone.optional(),
  // The owner's language when left out.
  language: personFields.language.optional(),
  role: staffRoleSchema.default('junior_stylist'),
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
