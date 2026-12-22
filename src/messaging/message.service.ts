import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { conversationParticipants, messages } from '../db/schema/index.js';
import type { Message, MessagePageDto, MessageQueryDto } from './chat.contracts.js';
import { toMessage } from './conversation-reader.service.js';

// A chat of other people answers "not found", like one that does not exist.
@Injectable()
export class MessageService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  // Newest first.
  async list(
    userId: string,
    conversationId: string,
    { before, limit }: MessageQueryDto,
  ): Promise<MessagePageDto> {
    await this.requireParticipant(userId, conversationId);
    const rows = await this.db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          before ? this.isOlderThan(before, conversationId) : undefined,
        ),
      )
      .orderBy(desc(messages.sentAt), desc(messages.id))
      .limit(limit + 1);
    return { items: rows.slice(0, limit).map(toMessage), hasNext: rows.length > limit };
  }

  // Compared inside the database, which keeps the exact time.
  private isOlderThan(messageId: string, conversationId: string) {
    const known = this.db
      .select({ sentAt: messages.sentAt, id: messages.id })
      .from(messages)
      .where(and(eq(messages.id, messageId), eq(messages.conversationId, conversationId)));
    return sql`(${messages.sentAt}, ${messages.id}) < (${known})`;
  }

  // A new message brings the chat back for those who had removed it from their list.
  async send(userId: string, conversationId: string, body: string): Promise<Message> {
    await this.requireParticipant(userId, conversationId);
    return this.db.transaction(async (tx) => {
      const [message] = await tx
        .insert(messages)
        .values({
          id: uuidv7(),
          conversationId,
          senderId: userId,
          body,
          sentAt: this.clock.now(),
        })
        .returning();
      if (!message) throw new Error('The message was not saved');
      await tx
        .update(conversationParticipants)
        .set({ hidden: false })
        .where(
          and(
            eq(conversationParticipants.conversationId, conversationId),
            eq(conversationParticipants.hidden, true),
          ),
        );
      return toMessage(message);
    });
  }

  // Read up to the last message they saw, so one that arrives meanwhile stays unread. Never goes back.
  async markRead(userId: string, conversationId: string, lastMessageId: string): Promise<void> {
    await this.requireParticipant(userId, conversationId);
    const seen = this.db
      .select({ sentAt: messages.sentAt })
      .from(messages)
      .where(and(eq(messages.id, lastMessageId), eq(messages.conversationId, conversationId)));
    const [row] = await seen;
    if (!row) throw new AppError('common.not_found');
    await this.db
      .update(conversationParticipants)
      .set({ lastReadAt: sql`greatest(${conversationParticipants.lastReadAt}, (${seen}))` })
      .where(this.isParticipant(userId, conversationId));
  }

  // Only for the caller; the others keep the chat.
  async hide(userId: string, conversationId: string): Promise<void> {
    const hidden = await this.db
      .update(conversationParticipants)
      .set({ hidden: true })
      .where(this.isParticipant(userId, conversationId))
      .returning({ userId: conversationParticipants.userId });
    if (hidden.length === 0) throw new AppError('common.not_found');
  }

  async remove(userId: string, messageId: string): Promise<void> {
    const removed = await this.db
      .delete(messages)
      .where(and(eq(messages.id, messageId), eq(messages.senderId, userId)))
      .returning({ id: messages.id });
    if (removed.length === 0) throw new AppError('common.not_found');
  }

  private async requireParticipant(userId: string, conversationId: string): Promise<void> {
    const [found] = await this.db
      .select({ userId: conversationParticipants.userId })
      .from(conversationParticipants)
      .where(this.isParticipant(userId, conversationId));
    if (!found) throw new AppError('common.not_found');
  }

  private isParticipant(userId: string, conversationId: string) {
    return and(
      eq(conversationParticipants.userId, userId),
      eq(conversationParticipants.conversationId, conversationId),
    );
  }
}
