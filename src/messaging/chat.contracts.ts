import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import {
  mediaKindSchema,
  personSchema,
  reservationStatusSchema,
} from '../common/shared.contracts.js';

export const messageSchema = z
  .object({
    id: z.uuid(),
    conversationId: z.uuid(),
    senderId: z.uuid(),
    // Empty when there are only attachments.
    body: z.string(),
    attachments: z.array(
      z
        .object({
          id: z.uuid(),
          type: mediaKindSchema,
          mimeType: z.string(),
          url: z.string(),
          expiresAt: z.iso.datetime(),
        })
        .meta({ id: 'MessageAttachmentDto' }),
    ),
    sentAt: z.iso.datetime(),
  })
  .meta({ id: 'MessageDto' });

export const conversationSchema = z
  .object({
    id: z.uuid(),
    reservation: z
      .object({
        id: z.uuid(),
        status: reservationStatusSchema,
        startsAt: z.iso.datetime(),
        timezone: z.string(),
        hairstyleName: z.string(),
      })
      .meta({ id: 'ConversationReservationDto' }),
    // A message is read by someone when it was sent no later than their lastReadAt.
    participants: z.array(
      personSchema
        .extend({
          lastReadAt: z.iso.datetime().nullable(),
        })
        .meta({ id: 'ConversationParticipantDto' }),
    ),
    lastMessage: messageSchema.nullable(),
    unreadCount: z.number().int(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'ConversationDto' });

export type Message = z.infer<typeof messageSchema>;
export type Conversation = z.infer<typeof conversationSchema>;

export class ConversationQueryDto extends createZodDto(paginationQuerySchema) {}
export class ConversationDto extends createZodDto(conversationSchema) {}
export class ConversationPageDto extends createZodDto(pageSchema(conversationSchema)) {}
export class ConversationParamsDto extends createZodDto(z.object({ conversationId: z.uuid() })) {}
export class MessageParamsDto extends createZodDto(z.object({ messageId: z.uuid() })) {}
export class UnreadDto extends createZodDto(z.object({ unreadCount: z.number().int() })) {}
export class MessageDto extends createZodDto(messageSchema) {}

// `before` is the oldest message the app already has: an offset would shift with each new message.
export class MessageQueryDto extends createZodDto(
  z.object({
    before: z.uuid().optional(),
    limit: paginationQuerySchema.shape.limit,
  }),
) {}
export class MessagePageDto extends createZodDto(
  z.object({ items: z.array(messageSchema), hasNext: z.boolean() }),
) {}
export class SendMessageDto extends createZodDto(
  z
    .object({
      body: z.string().trim().max(4000).default(''),
      fileIds: z.array(z.uuid()).max(10).default([]),
    })
    .refine((message) => message.body || message.fileIds.length > 0, {
      path: ['body'],
      message: 'a text or a file is needed',
    }),
) {}
export class MarkReadDto extends createZodDto(z.object({ lastMessageId: z.uuid() })) {}
