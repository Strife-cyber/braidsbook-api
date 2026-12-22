import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { hairdresserServices, hairstyleImages, hairstyles } from '../db/schema/index.js';
import { FileService } from '../files/file.service.js';
import type { MyServiceDto } from './my-service.contracts.js';
import { MyServiceService } from './my-service.service.js';
import { WorkplaceService } from './workplace.service.js';

@Injectable()
export class ServicePictureService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly files: FileService,
    private readonly services: MyServiceService,
    private readonly workplaces: WorkplaceService,
  ) {}

  // The full list: pictures left out are removed. Catalogue hairstyles keep their own pictures.
  async set(hairdresserId: string, serviceId: string, fileIds: string[]): Promise<MyServiceDto> {
    const { currency } = await this.workplaces.of(hairdresserId);
    const hairstyleId = await this.ownHairstyle(hairdresserId, serviceId);
    const before = await this.db
      .select({ fileId: hairstyleImages.fileId })
      .from(hairstyleImages)
      .where(eq(hairstyleImages.hairstyleId, hairstyleId));
    const current = before.map((row) => row.fileId);
    const added = [...new Set(fileIds)].filter((id) => !current.includes(id));
    const removed = current.filter((id) => !fileIds.includes(id));
    await this.files.requireUploaded(hairdresserId, added, ['image']);
    await this.db.transaction(async (tx) => {
      if (removed.length > 0) {
        await tx
          .delete(hairstyleImages)
          .where(
            and(
              eq(hairstyleImages.hairstyleId, hairstyleId),
              inArray(hairstyleImages.fileId, removed),
            ),
          );
        await this.files.release(tx, removed);
      }
      if (added.length > 0) {
        await tx
          .insert(hairstyleImages)
          .values(added.map((fileId) => ({ hairstyleId, fileId })))
          .onConflictDoNothing();
      }
    });
    return this.services.one(serviceId, currency);
  }

  private async ownHairstyle(hairdresserId: string, serviceId: string): Promise<string> {
    const [service] = await this.db
      .select({
        hairstyleId: hairstyles.id,
        isOfficial: hairstyles.isOfficial,
        createdBy: hairstyles.createdBy,
      })
      .from(hairdresserServices)
      .innerJoin(hairstyles, eq(hairstyles.id, hairdresserServices.hairstyleId))
      .where(
        and(
          eq(hairdresserServices.id, serviceId),
          eq(hairdresserServices.hairdresserId, hairdresserId),
        ),
      );
    if (!service) throw new AppError('common.not_found');
    if (service.isOfficial || service.createdBy !== hairdresserId) {
      throw new AppError('service.official_hairstyle');
    }
    return service.hairstyleId;
  }
}
