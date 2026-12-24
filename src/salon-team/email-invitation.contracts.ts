import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema } from '../common/pagination/pagination.js';
import { invitationCodeSchema, personFields } from '../identity/registration.contracts.js';
import { invitingSalonSchema } from './invitation.contracts.js';

// The code is only in the mail: the salon never sees it.
export const emailInvitationSchema = z
  .object({ id: z.uuid(), email: z.string(), expiresAt: z.iso.datetime() })
  .meta({ id: 'EmailInvitationDto' });

export const foundInvitationSchema = z.object({
  salon: invitingSalonSchema,
  email: z.string(),
  // True: they log in and accept. False: they sign up with the code.
  hasAccount: z.boolean(),
});

export class InviteByEmailDto extends createZodDto(z.object({ email: personFields.email })) {}
export class InvitationCodeDto extends createZodDto(z.object({ code: invitationCodeSchema })) {}
export class EmailInvitationDto extends createZodDto(emailInvitationSchema) {}
export class EmailInvitationPageDto extends createZodDto(pageSchema(emailInvitationSchema)) {}
export class FoundInvitationDto extends createZodDto(foundInvitationSchema) {}
export class EmailInvitationParamsDto extends createZodDto(
  z.object({ salonId: z.uuid(), invitationId: z.uuid() }),
) {}
