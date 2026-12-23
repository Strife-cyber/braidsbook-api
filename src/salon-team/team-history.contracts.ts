import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { personSchema } from '../common/shared.contracts.js';
import { staffRoleSchema } from '../professionals/staff-roles.js';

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
const actionSchema = z.enum(MEMBER_ACTIONS).meta({ id: 'MemberAction' });

// What a row of the audit log holds about a member.
export const memberDetailsSchema = z.object({
  hairdresserId: z.uuid(),
  from: staffRoleSchema.nullable().default(null),
  to: staffRoleSchema.nullable().default(null),
  reason: z.string().default(''),
  cancelledReservations: z.number().int().default(0),
});

export const teamEventSchema = z
  .object({
    id: z.uuid(),
    action: actionSchema,
    hairdresser: personSchema,
    // Who did it. The names of a deleted account are empty.
    actor: personSchema.nullable(),
    // For a change of role.
    oldRole: staffRoleSchema.nullable(),
    newRole: staffRoleSchema.nullable(),
    reason: z.string(),
    // For a departure.
    cancelledReservations: z.number().int(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'TeamEventDto' });

export class ListTeamEventsDto extends createZodDto(
  paginationQuerySchema.extend({
    action: actionSchema.optional(),
    hairdresserId: z.uuid().optional(),
  }),
) {}
export class TeamEventPageDto extends createZodDto(pageSchema(teamEventSchema)) {}
