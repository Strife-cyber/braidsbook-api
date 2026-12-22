import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, isNull, lt, ne, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { Clock } from '../common/clock/clock.js';
import { FileUrls } from '../common/files/file-urls.js';
import type { Language } from '../common/i18n/language.js';
import { DB, type Db } from '../db/db.module.js';
import {
  conversationParticipants,
  files,
  messageAttachments,
  messages,
  userProfiles,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { kindOf, type MediaKind } from '../files/file.contracts.js';
import { defineJob } from '../jobs/job.js';
import { JobService } from '../jobs/jobs.service.js';
import { DeviceService } from '../notifications/device.service.js';

export const pushMessage = defineJob('chat.push', z.object({ messageId: z.uuid() }));

const avatar = alias(files, 'avatar');
const DELAY_MS = 5000;
const TTL_SECONDS = 86_400;
const MAX_BODY = 120;
const ATTACHMENT: Record<Language, Record<MediaKind, string>> = {
  fr: { image: 'Photo', video: 'Vidéo' },
  en: { image: 'Photo', video: 'Video' },
};

// A message is pushed a few seconds later, to those who have not read it by then: someone looking
// at the chat is not disturbed. No tracking of who is connected, so it holds with many servers.
@Injectable()
export class ChatPush implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly jobs: JobService,
    private readonly devices: DeviceService,
    private readonly fileUrls: FileUrls,
  ) {}

  onModuleInit(): void {
    this.jobs.handle(pushMessage, ({ messageId }) => this.push(messageId));
  }

  async plan(tx: Tx, messageId: string): Promise<void> {
    const at = new Date(this.clock.now().getTime() + DELAY_MS);
    await this.jobs.schedule(tx, pushMessage, { messageId }, at);
  }

  private async push(messageId: string): Promise<void> {
    const [message] = await this.db
      .select({
        conversationId: messages.conversationId,
        senderId: messages.senderId,
        senderName: userProfiles.firstName,
        body: messages.body,
        sentAt: messages.sentAt,
        mimeType: files.mimeType,
        avatarKey: avatar.storageKey,
      })
      .from(messages)
      .innerJoin(userProfiles, eq(userProfiles.userId, messages.senderId))
      .leftJoin(avatar, eq(avatar.id, userProfiles.avatarFileId))
      .leftJoin(messageAttachments, eq(messageAttachments.messageId, messages.id))
      .leftJoin(files, eq(files.id, messageAttachments.fileId))
      .where(eq(messages.id, messageId))
      .orderBy(messageAttachments.position)
      .limit(1);
    if (!message) return;
    if (this.clock.now().getTime() - message.sentAt.getTime() > TTL_SECONDS * 1000) return;
    const { conversationId, senderId, mimeType, avatarKey } = message;
    const readers = await this.db
      .select({ id: userProfiles.userId, language: userProfiles.language })
      .from(conversationParticipants)
      .innerJoin(userProfiles, eq(userProfiles.userId, conversationParticipants.userId))
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          ne(conversationParticipants.userId, senderId),
          or(
            isNull(conversationParticipants.lastReadAt),
            lt(conversationParticipants.lastReadAt, message.sentAt),
          ),
        ),
      );
    const results = await Promise.allSettled(
      readers.map(({ id, language }) =>
        this.devices.push(id, {
          title: message.senderName || 'Braidsbook',
          body: shorten(message.body) || ATTACHMENT[language][kindOf(mimeType ?? '')],
          // Who wrote, never the private picture they sent: this shows on a locked phone.
          imageUrl: avatarKey && this.fileUrls.publicUrl(avatarKey),
          data: { type: 'chat_message', conversationId, messageId },
          tag: conversationId,
          ttlSeconds: TTL_SECONDS,
        }),
      ),
    );
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
}

// By character, not by code unit, so an emoji is never cut in half.
function shorten(text: string): string {
  const characters = [...text];
  return characters.length > MAX_BODY ? `${characters.slice(0, MAX_BODY).join('')}…` : text;
}
