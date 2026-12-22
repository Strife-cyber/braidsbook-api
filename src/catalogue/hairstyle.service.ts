import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, ilike, inArray } from 'drizzle-orm';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage, orderByWithTiebreaker } from '../common/pagination/pagination.js';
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
      query.search ? ilike(hairstyles.name, `%${escapeLike(query.search)}%`) : undefined,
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
  private async imagesOf(hairstyleIds: string[]): Promise<Map<string, string[]>> {
    const images = new Map<string, string[]>();
    if (hairstyleIds.length === 0) return images;
    const rows = await this.db
      .select({ hairstyleId: hairstyleImages.hairstyleId, storageKey: files.storageKey })
      .from(hairstyleImages)
      .innerJoin(files, eq(files.id, hairstyleImages.fileId))
      .where(inArray(hairstyleImages.hairstyleId, hairstyleIds))
      .orderBy(asc(files.id));
    for (const row of rows) {
      const urls = images.get(row.hairstyleId) ?? [];
      urls.push(this.fileUrls.publicUrl(row.storageKey));
      images.set(row.hairstyleId, urls);
    }
    return images;
  }
}

// A typed % or _ is searched as a character, not as a wildcard.
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&');
}
