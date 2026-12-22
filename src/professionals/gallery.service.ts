import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage, type PaginationQuery } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import { files, hairdresserPhotos, salonPhotos, salons } from '../db/schema/index.js';
import type { GalleryPageDto } from './gallery.contracts.js';
import { HairdresserService } from './hairdresser.service.js';
import { SalonService } from './salon.service.js';

const mediaColumns = {
  id: files.id,
  storageKey: files.storageKey,
  mimeType: files.mimeType,
  uploadedAt: files.uploadedAt,
};
type MediaRow = { id: string; storageKey: string; mimeType: string; uploadedAt: Date };

// Deleting takes the picture out of the gallery and keeps its files row: an imported file can also
// be an avatar or illustrate a hairstyle. Unused files are cleaned up with the uploads (D4).
@Injectable()
export class GalleryService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly fileUrls: FileUrls,
    private readonly hairdressers: HairdresserService,
    private readonly salons: SalonService,
  ) {}

  async ofHairdresser(hairdresserId: string, page: PaginationQuery): Promise<GalleryPageDto> {
    await this.hairdressers.requireVisible(hairdresserId);
    const where = eq(hairdresserPhotos.hairdresserId, hairdresserId);
    const [rows, [counted]] = await Promise.all([
      this.db
        .select(mediaColumns)
        .from(hairdresserPhotos)
        .innerJoin(files, eq(files.id, hairdresserPhotos.fileId))
        .where(where)
        .orderBy(asc(files.uploadedAt), asc(files.id))
        .offset(page.offset)
        .limit(page.limit),
      this.db.select({ total: count() }).from(hairdresserPhotos).where(where),
    ]);
    return makePage(this.toItems(rows), counted?.total ?? 0, page);
  }

  async ofSalon(salonId: string, page: PaginationQuery): Promise<GalleryPageDto> {
    await this.salons.requireVisible(salonId);
    const where = eq(salonPhotos.salonId, salonId);
    const [rows, [counted]] = await Promise.all([
      this.db
        .select(mediaColumns)
        .from(salonPhotos)
        .innerJoin(files, eq(files.id, salonPhotos.fileId))
        .where(where)
        .orderBy(asc(files.uploadedAt), asc(files.id))
        .offset(page.offset)
        .limit(page.limit),
      this.db.select({ total: count() }).from(salonPhotos).where(where),
    ]);
    return makePage(this.toItems(rows), counted?.total ?? 0, page);
  }

  async deleteFromHairdresser(userId: string, hairdresserId: string, mediaId: string) {
    if (userId !== hairdresserId) throw new AppError('auth.forbidden');
    const deleted = await this.db
      .delete(hairdresserPhotos)
      .where(
        and(
          eq(hairdresserPhotos.hairdresserId, hairdresserId),
          eq(hairdresserPhotos.fileId, mediaId),
        ),
      )
      .returning({ id: hairdresserPhotos.fileId });
    if (deleted.length === 0) throw new AppError('common.not_found');
  }

  async deleteFromSalon(userId: string, salonId: string, mediaId: string) {
    const [salon] = await this.db
      .select({ ownerId: salons.ownerId })
      .from(salons)
      .where(eq(salons.id, salonId));
    if (!salon) throw new AppError('common.not_found');
    if (salon.ownerId !== userId) throw new AppError('auth.forbidden');
    const deleted = await this.db
      .delete(salonPhotos)
      .where(and(eq(salonPhotos.salonId, salonId), eq(salonPhotos.fileId, mediaId)))
      .returning({ id: salonPhotos.fileId });
    if (deleted.length === 0) throw new AppError('common.not_found');
  }

  private toItems(rows: MediaRow[]): GalleryPageDto['items'] {
    return rows.map((row) => ({
      id: row.id,
      type: row.mimeType.startsWith('video/') ? 'video' : 'image',
      url: this.fileUrls.publicUrl(row.storageKey),
      mimeType: row.mimeType,
      uploadedAt: row.uploadedAt.toISOString(),
    }));
  }
}
