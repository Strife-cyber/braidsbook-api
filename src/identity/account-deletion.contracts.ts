import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const DELETION_REASONS = [
  'not_need',
  'expensive',
  'hard_to_use',
  'no_hairdresser_nearby',
  'bad_experience',
  'too_many_notifications',
  'few_bookings',
  'other_tool',
  'stop_activity',
  'salon_closing',
  'other',
] as const;

export const deleteAccountSchema = z.object({
  // Social accounts have no password; they are asked to confirm with the flag only.
  password: z.string().min(1).max(256).optional(),
  // A plain boolean in the docs: generators turn a constant into an enum.
  confirmDeletion: z.literal(true).meta({ const: undefined }),
  reason: z.enum(DELETION_REASONS).meta({ id: 'DeletionReason' }).optional(),
  details: z.string().trim().max(1000).optional(),
});

export const deletionCheckSchema = z.object({
  upcomingReservations: z.number().int(),
  openOrders: z.number().int(),
  liveSubscription: z.boolean(),
  activeSalon: z.boolean(),
  // Nobody could name another one.
  lastSuperAdmin: z.boolean(),
  canDelete: z.boolean(),
  requiresPassword: z.boolean(),
});

export class DeleteAccountDto extends createZodDto(deleteAccountSchema) {}
export class DeletionCheckDto extends createZodDto(deletionCheckSchema) {}
