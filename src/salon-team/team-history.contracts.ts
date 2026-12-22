import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { personSchema } from '../professionals/salon.contracts.js';
import { STAFF_ROLES } from '../professionals/staff-roles.js';

export const MEMBER_ACTIONS = [
  'created',
  'joined',
  'approved',
  'suspended',
  'reactivated',
  'removed',
  'left',
  'role_changed',
] as const;
export type MemberAction = (typeof MEMBER_ACTIONS)[number];

// What a row of the audit log holds about a member.
export const memberDetailsSchema = z.object({
  hairdresserId: z.uuid(),
  from: z.enum(STAFF_ROLES).nullable().default(null),
  to: z.enum(STAFF_ROLES).nullable().default(null),
  reason: z.string().default(''),
  cancelledReservations: z.number().int().default(0),
});

export const teamEventSchema = z.object({
  id: z.uuid(),
  action: z.enum(MEMBER_ACTIONS),
  hairdresser: personSchema,
  // Who did it. The names of a deleted account are empty.
  actor: personSchema.nullable(),
  // For a change of role.
  oldRole: z.enum(STAFF_ROLES).nullable(),
  newRole: z.enum(STAFF_ROLES).nullable(),
  reason: z.string(),
  // For a departure.
  cancelledReservations: z.number().int(),
  createdAt: z.iso.datetime(),
});

export class ListTeamEventsDto extends createZodDto(
  paginationQuerySchema.extend({
    action: z.enum(MEMBER_ACTIONS).optional(),
    hairdresserId: z.uuid().optional(),
  }),
) {}
export class TeamEventPageDto extends createZodDto(pageSchema(teamEventSchema)) {}
