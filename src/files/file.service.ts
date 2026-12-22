import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { z } from 'zod';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { files } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { defineJob } from '../jobs/job.js';
import { JobService } from '../jobs/jobs.service.js';
import { SettingsService } from '../settings/settings.service.js';
import {
  EXTENSIONS,
  kindOf,
  type MediaKind,
  maxUploadBytes,
  type StartUploadDto,
  type UploadDto,
  type Visibility,
} from './file.contracts.js';
import { ObjectStorage, PRIVATE_PREFIX } from './object-storage.js';
import { isUnused } from './unused-file.js';

const LINK_SECONDS = 600;
const READ_SECONDS = 3600;
const UNUSED_AFTER_MS = 24 * 3_600_000;

export const removeUnusedFile = defineJob('file.remove_unused', z.object({ fileId: z.uuid() }));

const folderOf = (userId: string, visibility: Visibility) =>
  `${visibility === 'private' ? PRIVATE_PREFIX : 'uploads/'}${userId}/`;
// Imported pictures keep their old absolute address, which is not in our bucket.
const isImported = (storageKey: string) => /^https?:\/\//i.test(storageKey);

@Injectable()
export class FileService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly storage: ObjectStorage,
    private readonly settings: SettingsService,
    private readonly jobs: JobService,
  ) {
    this.jobs.handle(removeUnusedFile, ({ fileId }) => this.removeUnused(fileId));
  }

  // A file nobody used a day later is removed.
  async start(
    userId: string,
    { mimeType, sizeBytes, visibility }: StartUploadDto,
  ): Promise<UploadDto> {
    const max = await this.settings.get(maxUploadBytes);
    if (sizeBytes > max[kindOf(mimeType)]) throw new AppError('file.too_large');
    const fileId = uuidv7();
    const storageKey = `${folderOf(userId, visibility)}${fileId}.${EXTENSIONS[mimeType]}`;
    const now = this.clock.now().getTime();
    const uploadUrl = await this.storage.uploadUrl(storageKey, mimeType, sizeBytes, LINK_SECONDS);
    await this.db.transaction(async (tx) => {
      await tx.insert(files).values({ id: fileId, storageKey, mimeType });
      await this.jobs.schedule(tx, removeUnusedFile, { fileId }, new Date(now + UNUSED_AFTER_MS));
    });
    return {
      fileId,
      uploadUrl,
      headers: { 'content-type': mimeType },
      expiresAt: new Date(now + LINK_SECONDS * 1000).toISOString(),
    };
  }

  // Before a file is used anywhere: the caller uploaded it, it arrived, and it is the right kind.
  async requireUploaded(
    userId: string,
    fileIds: string[],
    kinds: MediaKind[],
    visibility: Visibility = 'public',
  ): Promise<void> {
    if (fileIds.length === 0) return;
    const rows = await this.db
      .select({ storageKey: files.storageKey, mimeType: files.mimeType })
      .from(files)
      .where(inArray(files.id, fileIds));
    const own = rows.filter((row) => row.storageKey.startsWith(folderOf(userId, visibility)));
    if (own.length < new Set(fileIds).size) throw new AppError('common.not_found');
    if (own.some((row) => !kinds.includes(kindOf(row.mimeType)))) {
      throw new AppError('file.wrong_type');
    }
    const arrived = await Promise.all(own.map((row) => this.storage.has(row.storageKey)));
    if (arrived.includes(false)) throw new AppError('file.not_uploaded');
  }

  // Whoever has the link can open the file until it expires: give it only to those who may.
  async privateLink(storageKey: string): Promise<{ url: string; expiresAt: string }> {
    const expiresAt = new Date(this.clock.now().getTime() + READ_SECONDS * 1000).toISOString();
    return { url: await this.storage.readUrl(storageKey, READ_SECONDS), expiresAt };
  }

  // Call it when something stops using these files; the ones still used elsewhere stay.
  async release(tx: Tx, fileIds: string[]): Promise<void> {
    for (const fileId of fileIds) {
      await this.jobs.schedule(tx, removeUnusedFile, { fileId }, this.clock.now());
    }
  }

  // The lock stops anyone from starting to use the file meanwhile. If the storage fails, the row
  // stays and the job runs again.
  private async removeUnused(fileId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [locked] = await tx
        .select({ storageKey: files.storageKey })
        .from(files)
        .where(eq(files.id, fileId))
        .for('update');
      if (!locked || isImported(locked.storageKey)) return;
      const removed = await tx
        .delete(files)
        .where(and(eq(files.id, fileId), isUnused(tx)))
        .returning({ id: files.id });
      if (removed.length > 0) await this.storage.remove(locked.storageKey);
    });
  }
}
