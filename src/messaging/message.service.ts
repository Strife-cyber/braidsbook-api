import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { conversationParticipants, messageAttachments, messages } from '../db/schema/index.js';
import { FileService } from '../files/file.service.js';
import { LiveEvents } from '../realtime/live-events.js';
import {
  ConversationParamsDto,
  type Message,
  type MessagePageDto,
  type MessageQueryDto,
  type SendMessageDto,
} from './chat.contracts.js';
import { ChatPush } from './chat-push.service.js';
import { MessagePresenter } from './message-presenter.service.js';

// A chat of other people answers "not found", like one that does not exist.
@Injectable()
export class MessageService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly files: FileService,
    private readonly presenter: MessagePresenter,
    private readonly live: LiveEvents,
    private readonly pushes: ChatPush,
  ) {
    this.live.on('chat:typing', (userId, data) => this.typing(userId, data));
  }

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
    const items = await this.presenter.present(rows.slice(0, limit));
    return { items, hasNext: rows.length > limit };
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
  async send(
    userId: string,
    conversationId: string,
    { body, fileIds }: SendMessageDto,
  ): Promise<Message> {
    await this.requireParticipant(userId, conversationId);
    const attached = [...new Set(fileIds)];
    await this.files.requireUploaded(userId, attached, ['image', 'video'], 'private');
    const saved = await this.db.transaction(async (tx) => {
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
      if (attached.length > 0) {
        await tx.insert(messageAttachments).values(
          attached.map((fileId, index) => ({
            messageId: message.id,
            position: index + 1,
            fileId,
          })),
        );
      }
      await tx
        .update(conversationParticipants)
        .set({ hidden: false })
        .where(
          and(
            eq(conversationParticipants.conversationId, conversationId),
            eq(conversationParticipants.hidden, true),
          ),
        );
      await this.pushes.plan(tx, message.id);
      return message;
    });
    const [message] = await this.presenter.present([saved]);
    if (!message) throw new Error('The message was not found');
    this.live.send(await this.people(conversationId), 'chat:message', message);
    return message;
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
    const [updated] = await this.db
      .update(conversationParticipants)
      .set({ lastReadAt: sql`greatest(${conversationParticipants.lastReadAt}, (${seen}))` })
      .where(this.isParticipant(userId, conversationId))
      .returning({ lastReadAt: conversationParticipants.lastReadAt });
    if (!updated?.lastReadAt) return;
    const lastReadAt = updated.lastReadAt.toISOString();
    const people = await this.people(conversationId);
    this.live.send(people, 'chat:read', { conversationId, userId, lastReadAt });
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
    const conversationId = await this.db.transaction(async (tx) => {
      const attached = await tx
        .select({ fileId: messageAttachments.fileId })
        .from(messageAttachments)
        .where(eq(messageAttachments.messageId, messageId));
      const removed = await tx
        .delete(messages)
        .where(and(eq(messages.id, messageId), eq(messages.senderId, userId)))
        .returning({ conversationId: messages.conversationId });
      const [message] = removed;
      if (!message) throw new AppError('common.not_found');
      await this.files.release(
        tx,
        attached.map((row) => row.fileId),
      );
      return message.conversationId;
    });
    const people = await this.people(conversationId);
    this.live.send(people, 'chat:message-deleted', { conversationId, messageId });
  }

  // Never saved. Wrong input or someone else's chat is simply ignored.
  private async typing(userId: string, data: unknown): Promise<void> {
    const parsed = ConversationParamsDto.schema.safeParse(data);
    if (!parsed.success) return;
    const { conversationId } = parsed.data;
    const people = await this.people(conversationId);
    if (!people.includes(userId)) return;
    const others = people.filter((id) => id !== userId);
    this.live.send(others, 'chat:typing', { conversationId, userId });
  }

  private async people(conversationId: string): Promise<string[]> {
    const rows = await this.db
      .select({ userId: conversationParticipants.userId })
      .from(conversationParticipants)
      .where(eq(conversationParticipants.conversationId, conversationId));
    return rows.map((row) => row.userId);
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
