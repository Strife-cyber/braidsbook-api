import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { personSchema } from '../common/shared.contracts.js';
import { callKind } from '../db/schema/index.js';

const kindSchema = z.enum(callKind.enumValues).meta({ id: 'CallKind' });

export const callSchema = z
  .object({
    id: z.uuid(),
    conversationId: z.uuid(),
    kind: kindSchema,
    status: z.enum(['ringing', 'in_progress', 'finished', 'missed']).meta({ id: 'CallStatus' }),
    caller: personSchema,
    startedAt: z.iso.datetime(),
    answeredAt: z.iso.datetime().nullable(),
    endedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'CallDto' });
export type Call = z.infer<typeof callSchema>;

// Why it stopped. Sent live only; the history keeps whether it was answered.
export type CallEndReason = 'hung_up' | 'cancelled' | 'declined' | 'no_answer' | 'disconnected';

export class CallDto extends createZodDto(callSchema) {}
export class CallPageDto extends createZodDto(pageSchema(callSchema)) {}
export class CallQueryDto extends createZodDto(paginationQuerySchema) {}
export class CallParamsDto extends createZodDto(z.object({ callId: z.uuid() })) {}
export class StartCallDto extends createZodDto(z.object({ kind: kindSchema })) {}
// What the LiveKit client needs to enter the call: its address and a personal, short-lived token.
export class CallAccessDto extends createZodDto(
  z.object({ call: callSchema, url: z.string(), token: z.string() }),
) {}
