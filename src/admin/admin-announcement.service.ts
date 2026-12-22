import { Inject, Injectable } from '@nestjs/common';
import { asc, count, desc, eq, inArray } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import { announcementImages, announcements, files } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { FileService } from '../files/file.service.js';
import type {
  AdminAnnouncementDto,
  AdminAnnouncementPageDto,
  CreateAnnouncementDto,
  ListAnnouncementsDto,
  UpdateAnnouncementDto,
} from './admin-content.contracts.js';
import { AuditService } from './audit.service.js';

type Row = typeof announcements.$inferSelect;

@Injectable()
export class AdminAnnouncementService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly fileUrls: FileUrls,
    private readonly files: FileService,
    private readonly audit: AuditService,
  ) {}

  // Newest first, also those switched off.
  async list(query: ListAnnouncementsDto): Promise<AdminAnnouncementPageDto> {
    const where = query.active === undefined ? undefined : eq(announcements.active, query.active);
    const [rows, [counted]] = await Promise.all([
      this.db
        .select()
        .from(announcements)
        .where(where)
        .orderBy(desc(announcements.createdAt), desc(announcements.id))
        .offset(query.offset)
        .limit(query.limit),
      this.db.select({ total: count() }).from(announcements).where(where),
    ]);
    return makePage(await this.present(rows), counted?.total ?? 0, query);
  }

  async one(id: string): Promise<AdminAnnouncementDto> {
    const rows = await this.db.select().from(announcements).where(eq(announcements.id, id));
    const [announcement] = await this.present(rows);
    if (!announcement) throw new AppError('common.not_found');
    return announcement;
  }

  async create(actorId: string, input: CreateAnnouncementDto): Promise<AdminAnnouncementDto> {
    const { imageFileIds, ...fields } = input;
    const id = uuidv7();
    await this.db.transaction(async (tx) => {
      await tx.insert(announcements).values({ ...fields, id, createdAt: this.clock.now() });
      await this.setPictures(tx, actorId, id, imageFileIds);
      await this.record(tx, actorId, id, 'created', fields.title);
    });
    return this.one(id);
  }

  async update(
    actorId: string,
    id: string,
    input: UpdateAnnouncementDto,
  ): Promise<AdminAnnouncementDto> {
    const { imageFileIds, ...fields } = input;
    await this.db.transaction(async (tx) => {
      const { title } = await this.lock(tx, id);
      if (Object.values(fields).some((value) => value !== undefined)) {
        await tx.update(announcements).set(fields).where(eq(announcements.id, id));
      }
      if (imageFileIds) await this.setPictures(tx, actorId, id, imageFileIds);
      await this.record(tx, actorId, id, 'changed', input.title ?? title);
    });
    return this.one(id);
  }

  async remove(actorId: string, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const { title } = await this.lock(tx, id);
      const pictures = await this.picturesOf(tx, id);
      await tx.delete(announcements).where(eq(announcements.id, id));
      await this.files.release(tx, pictures);
      await this.record(tx, actorId, id, 'deleted', title);
    });
  }

  private async lock(tx: Tx, id: string): Promise<{ title: string }> {
    const [row] = await tx
      .select({ title: announcements.title })
      .from(announcements)
      .where(eq(announcements.id, id))
      .for('update');
    if (!row) throw new AppError('common.not_found');
    return row;
  }

  // Pictures already there may have been sent by another administrator.
  private async setPictures(tx: Tx, actorId: string, id: string, fileIds: string[]) {
    const wanted = [...new Set(fileIds)];
    const current = await this.picturesOf(tx, id);
    const added = wanted.filter((fileId) => !current.includes(fileId));
    await this.files.requireUploaded(actorId, added, ['image']);
    await tx.delete(announcementImages).where(eq(announcementImages.announcementId, id));
    if (wanted.length > 0) {
      await tx
        .insert(announcementImages)
        .values(wanted.map((fileId, position) => ({ announcementId: id, position, fileId })));
    }
    await this.files.release(
      tx,
      current.filter((fileId) => !wanted.includes(fileId)),
    );
  }

  private async picturesOf(tx: Tx, id: string): Promise<string[]> {
    const rows = await tx
      .select({ fileId: announcementImages.fileId })
      .from(announcementImages)
      .where(eq(announcementImages.announcementId, id));
    return rows.map((row) => row.fileId);
  }

  private record(tx: Tx, actorId: string, id: string, what: string, title: string) {
    return this.audit.record(tx, {
      actorId,
      action: `announcement.${what}`,
      entityType: 'announcement',
      entityId: id,
      details: { title },
    });
  }

  private async present(rows: Row[]): Promise<AdminAnnouncementDto[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.id);
    const pictures = await this.db
      .select({
        announcementId: announcementImages.announcementId,
        id: files.id,
        storageKey: files.storageKey,
      })
      .from(announcementImages)
      .innerJoin(files, eq(files.id, announcementImages.fileId))
      .where(inArray(announcementImages.announcementId, ids))
      .orderBy(asc(announcementImages.position));
    return rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      images: pictures
        .filter((picture) => picture.announcementId === row.id)
        .map(({ id, storageKey }) => ({ id, url: this.fileUrls.publicUrl(storageKey) })),
    }));
  }
}
