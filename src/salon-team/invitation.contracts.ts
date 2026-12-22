import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema } from '../common/pagination/pagination.js';
import { placeSchema } from '../geography/place.contracts.js';

export const sentInvitationSchema = z.object({
  hairdresser: z.object({
    id: z.uuid(),
    firstName: z.string(),
    lastName: z.string(),
    avatarUrl: z.string().nullable(),
  }),
  expiresAt: z.iso.datetime(),
});

export const receivedInvitationSchema = z.object({
  salon: z.object({
    id: z.uuid(),
    name: z.string(),
    logoUrl: z.string().nullable(),
    place: placeSchema,
  }),
  expiresAt: z.iso.datetime(),
});

export class InviteDto extends createZodDto(z.object({ hairdresserId: z.uuid() })) {}
export class SentInvitationDto extends createZodDto(sentInvitationSchema) {}
export class SentInvitationPageDto extends createZodDto(pageSchema(sentInvitationSchema)) {}
export class ReceivedInvitationPageDto extends createZodDto(pageSchema(receivedInvitationSchema)) {}
