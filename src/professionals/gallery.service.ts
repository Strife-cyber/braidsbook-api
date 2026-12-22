import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage, type PaginationQuery } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import { files, hairdresserPhotos, hairdressers, salonPhotos, salons } from '../db/schema/index.js';
import { FileService } from '../files/file.service.js';
import { PlanService } from '../subscriptions/plan.service.js';
import type { GalleryItemDto, GalleryPageDto } from './gallery.contracts.js';
import { HairdresserService } from './hairdresser.service.js';
import { SalonService } from './salon.service.js';
import { WorkplaceService } from './workplace.service.js';

const mediaColumns = {
  id: files.id,
  storageKey: files.storageKey,
  mimeType: files.mimeType,
  uploadedAt: files.uploadedAt,
};
type MediaRow = { id: string; storageKey: string; mimeType: string; uploadedAt: Date };

// Deleting takes the picture out of the gallery; the file goes too, unless something else uses it.
@Injectable()
export class GalleryService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly fileUrls: FileUrls,
    private readonly hairdressers: HairdresserService,
    private readonly salons: SalonService,
    private readonly files: FileService,
    private readonly plans: PlanService,
    private readonly workplaces: WorkplaceService,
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

  // Adding the same file twice changes nothing.
  async add(hairdresserId: string, fileId: string): Promise<GalleryItemDto> {
    const { planOwnerId } = await this.workplaces.of(hairdresserId);
    await this.files.requireUploaded(hairdresserId, [fileId], ['image', 'video']);
    await this.db.transaction(async (tx) => {
      // The lock makes two additions at once count one after the other.
      await tx
        .select({ id: hairdressers.userId })
        .from(hairdressers)
        .where(eq(hairdressers.userId, hairdresserId))
        .for('no key update');
      const added = await tx
        .insert(hairdresserPhotos)
        .values({ hairdresserId, fileId })
        .onConflictDoNothing()
        .returning({ id: hairdresserPhotos.fileId });
      if (added.length === 0) return;
      const limit = (await this.plans.limits(tx, [planOwnerId], 'photos')).get(planOwnerId);
      const [owned] = await tx
        .select({ total: count() })
        .from(hairdresserPhotos)
        .where(eq(hairdresserPhotos.hairdresserId, hairdresserId));
      if (limit !== undefined && (owned?.total ?? 0) > limit) {
        throw new AppError('plan.limit_reached');
      }
    });
    const [item] = this.toItems(
      await this.db.select(mediaColumns).from(files).where(eq(files.id, fileId)),
    );
    if (!item) throw new AppError('common.not_found');
    return item;
  }

  async deleteFromHairdresser(userId: string, hairdresserId: string, mediaId: string) {
    if (userId !== hairdresserId) throw new AppError('auth.forbidden');
    await this.db.transaction(async (tx) => {
      const deleted = await tx
        .delete(hairdresserPhotos)
        .where(
          and(
            eq(hairdresserPhotos.hairdresserId, hairdresserId),
            eq(hairdresserPhotos.fileId, mediaId),
          ),
        )
        .returning({ id: hairdresserPhotos.fileId });
      if (deleted.length === 0) throw new AppError('common.not_found');
      await this.files.release(tx, [mediaId]);
    });
  }

  async deleteFromSalon(userId: string, salonId: string, mediaId: string) {
    const [salon] = await this.db
      .select({ ownerId: salons.ownerId })
      .from(salons)
      .where(eq(salons.id, salonId));
    if (!salon) throw new AppError('common.not_found');
    if (salon.ownerId !== userId) throw new AppError('auth.forbidden');
    await this.db.transaction(async (tx) => {
      const deleted = await tx
        .delete(salonPhotos)
        .where(and(eq(salonPhotos.salonId, salonId), eq(salonPhotos.fileId, mediaId)))
        .returning({ id: salonPhotos.fileId });
      if (deleted.length === 0) throw new AppError('common.not_found');
      await this.files.release(tx, [mediaId]);
    });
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
