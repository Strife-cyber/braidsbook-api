import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema } from '../common/pagination/pagination.js';
import { personSchema } from '../common/shared.contracts.js';
import { placeSchema } from '../geography/place.contracts.js';

export const sentInvitationSchema = z
  .object({
    hairdresser: personSchema,
    expiresAt: z.iso.datetime(),
  })
  .meta({ id: 'SentInvitationDto' });

export const invitingSalonSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    logoUrl: z.string().nullable(),
    place: placeSchema,
  })
  .meta({ id: 'InvitingSalonDto' });

export const receivedInvitationSchema = z
  .object({
    salon: invitingSalonSchema,
    expiresAt: z.iso.datetime(),
  })
  .meta({ id: 'ReceivedInvitationDto' });

export class InviteDto extends createZodDto(z.object({ hairdresserId: z.uuid() })) {}
export class SentInvitationDto extends createZodDto(sentInvitationSchema) {}
export class SentInvitationPageDto extends createZodDto(pageSchema(sentInvitationSchema)) {}
export class ReceivedInvitationPageDto extends createZodDto(pageSchema(receivedInvitationSchema)) {}
