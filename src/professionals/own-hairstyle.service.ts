import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, notExists, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import {
  hairdresserServices,
  hairstyleImages,
  hairstyles,
  reservations,
  salonServices,
  serviceProposals,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { FileService } from '../files/file.service.js';
import type { AddServiceDto } from './my-service.contracts.js';

type OwnHairstyle = NonNullable<AddServiceDto['hairstyle']>;

// Hairstyles outside the catalogue belong to whoever added them: a hairdresser, or the owner of a
// salon. The services of both follow the same rules.
@Injectable()
export class OwnHairstyleService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly files: FileService,
  ) {}

  // The hairstyle of a new service: one of the catalogue, or a new one of their own.
  async forService(
    tx: Tx,
    userId: string,
    input: Pick<AddServiceDto, 'hairstyleId' | 'hairstyle'>,
    offeredNames: string[],
  ): Promise<string> {
    if (input.hairstyle) {
      const name = input.hairstyle.name.toLowerCase();
      if (offeredNames.some((offered) => offered.toLowerCase() === name)) {
        throw new AppError('service.already_offered');
      }
      const id = uuidv7();
      await tx.insert(hairstyles).values({ ...input.hairstyle, id, createdBy: userId });
      return id;
    }
    if (!input.hairstyleId) throw new AppError('registration.unknown_hairstyle');
    const [known] = await tx
      .select({ id: hairstyles.id })
      .from(hairstyles)
      .where(and(eq(hairstyles.id, input.hairstyleId), eq(hairstyles.isOfficial, true)));
    if (!known) throw new AppError('registration.unknown_hairstyle');
    return known.id;
  }

  async change(tx: Tx, userId: string, hairstyleId: string, input: OwnHairstyle): Promise<void> {
    const changed = await tx
      .update(hairstyles)
      .set(input)
      .where(this.isOwn(userId, hairstyleId))
      .returning({ id: hairstyles.id });
    if (changed.length === 0) throw new AppError('service.official_hairstyle');
  }

  // Called once the service is gone. A booking, a proposal or another service may still point at it.
  async removeIfUnused(tx: Tx, userId: string, hairstyleId: string): Promise<void> {
    const one = { one: sql`1` };
    const pictures = await tx
      .select({ fileId: hairstyleImages.fileId })
      .from(hairstyleImages)
      .where(eq(hairstyleImages.hairstyleId, hairstyleId));
    const users = [reservations, salonServices, hairdresserServices, serviceProposals].map(
      (table) => notExists(tx.select(one).from(table).where(eq(table.hairstyleId, hairstyles.id))),
    );
    const deleted = await tx
      .delete(hairstyles)
      .where(and(this.isOwn(userId, hairstyleId), ...users))
      .returning({ id: hairstyles.id });
    if (deleted.length === 0) return;
    await this.files.release(
      tx,
      pictures.map((picture) => picture.fileId),
    );
  }

  // The full list: pictures left out are removed. Catalogue hairstyles keep their own pictures.
  async setPictures(userId: string, hairstyleId: string, fileIds: string[]): Promise<void> {
    const [own] = await this.db
      .select({ id: hairstyles.id })
      .from(hairstyles)
      .where(this.isOwn(userId, hairstyleId));
    if (!own) throw new AppError('service.official_hairstyle');
    const before = await this.db
      .select({ fileId: hairstyleImages.fileId })
      .from(hairstyleImages)
      .where(eq(hairstyleImages.hairstyleId, hairstyleId));
    const current = before.map((row) => row.fileId);
    const added = [...new Set(fileIds)].filter((id) => !current.includes(id));
    const removed = current.filter((id) => !fileIds.includes(id));
    await this.files.requireUploaded(userId, added, ['image']);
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
  }

  private isOwn(userId: string, hairstyleId: string) {
    return and(
      eq(hairstyles.id, hairstyleId),
      eq(hairstyles.createdBy, userId),
      eq(hairstyles.isOfficial, false),
    );
  }
}
