import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, inArray } from 'drizzle-orm';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage, orderByWithTiebreaker } from '../common/pagination/pagination.js';
import { contains } from '../db/contains.js';
import { DB, type Db } from '../db/db.module.js';
import { files, hairstyleImages, hairstyles } from '../db/schema/index.js';
import type { HairstylePageDto, ListHairstylesDto } from './hairstyle.contracts.js';

@Injectable()
export class HairstyleService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly fileUrls: FileUrls,
  ) {}

  // Only the official catalogue; hairstyles created by a professional stay on their own page.
  async listOfficial(query: ListHairstylesDto): Promise<HairstylePageDto> {
    const where = and(
      eq(hairstyles.isOfficial, true),
      query.type ? eq(hairstyles.type, query.type) : undefined,
      query.search ? contains(hairstyles.name, query.search) : undefined,
    );
    const [rows, [counted]] = await Promise.all([
      this.db
        .select({
          id: hairstyles.id,
          name: hairstyles.name,
          description: hairstyles.description,
          type: hairstyles.type,
        })
        .from(hairstyles)
        .where(where)
        .orderBy(...orderByWithTiebreaker({ name: hairstyles.name }, hairstyles.id, 'name'))
        .offset(query.offset)
        .limit(query.limit),
      this.db.select({ total: count() }).from(hairstyles).where(where),
    ]);
    const images = await this.imagesOf(rows.map((row) => row.id));
    const items = rows.map((row) => ({ ...row, images: images.get(row.id) ?? [] }));
    return makePage(items, counted?.total ?? 0, query);
  }

  // Oldest picture first: file ids are UUIDv7, so they sort by creation time.
  async imagesOf(hairstyleIds: string[]): Promise<Map<string, string[]>> {
    const pictures = await this.picturesOf(hairstyleIds);
    return new Map([...pictures].map(([id, list]) => [id, list.map(({ url }) => url)]));
  }

  async picturesOf(hairstyleIds: string[]): Promise<Map<string, { id: string; url: string }[]>> {
    const images = new Map<string, { id: string; url: string }[]>();
    if (hairstyleIds.length === 0) return images;
    const rows = await this.db
      .select({
        hairstyleId: hairstyleImages.hairstyleId,
        id: files.id,
        storageKey: files.storageKey,
      })
      .from(hairstyleImages)
      .innerJoin(files, eq(files.id, hairstyleImages.fileId))
      .where(inArray(hairstyleImages.hairstyleId, hairstyleIds))
      .orderBy(asc(files.id));
    for (const row of rows) {
      const list = images.get(row.hairstyleId) ?? [];
      list.push({ id: row.id, url: this.fileUrls.publicUrl(row.storageKey) });
      images.set(row.hairstyleId, list);
    }
    return images;
  }
}
