import { Inject, Injectable } from '@nestjs/common';
import { asc, eq, inArray } from 'drizzle-orm';
import { DB, type Db } from '../db/db.module.js';
import { files, messageAttachments, type messages } from '../db/schema/index.js';
import { kindOf } from '../files/file.contracts.js';
import { FileService } from '../files/file.service.js';
import type { Message } from './chat.contracts.js';

// Gives out links to private files: callers check first that the reader takes part in the chat.
@Injectable()
export class MessagePresenter {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly files: FileService,
  ) {}

  async present(rows: (typeof messages.$inferSelect)[]): Promise<Message[]> {
    const attachments = await this.attachmentsOf(rows.map((row) => row.id));
    return rows.map((row) => ({
      ...row,
      sentAt: row.sentAt.toISOString(),
      attachments: attachments.get(row.id) ?? [],
    }));
  }

  private async attachmentsOf(ids: string[]): Promise<Map<string, Message['attachments']>> {
    const attachments = new Map<string, Message['attachments']>();
    if (ids.length === 0) return attachments;
    const rows = await this.db
      .select({
        messageId: messageAttachments.messageId,
        id: files.id,
        mimeType: files.mimeType,
        storageKey: files.storageKey,
      })
      .from(messageAttachments)
      .innerJoin(files, eq(files.id, messageAttachments.fileId))
      .where(inArray(messageAttachments.messageId, ids))
      .orderBy(asc(messageAttachments.messageId), asc(messageAttachments.position));
    const links = await Promise.all(rows.map((row) => this.files.privateLink(row.storageKey)));
    rows.forEach(({ messageId, storageKey: _, ...file }, index) => {
      const link = links[index];
      if (!link) return;
      const list = attachments.get(messageId) ?? [];
      list.push({ ...file, type: kindOf(file.mimeType), ...link });
      attachments.set(messageId, list);
    });
    return attachments;
  }
}
