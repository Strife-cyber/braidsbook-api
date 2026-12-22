import { Inject, Injectable } from '@nestjs/common';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import { FileUrls } from '../common/files/file-urls.js';
import { DB, type Db } from '../db/db.module.js';
import { announcementImages, announcements, files } from '../db/schema/index.js';
import type { AnnouncementListDto } from './announcement.contracts.js';

// The app shows a short carousel; more than this is an admin forgetting to switch old ones off.
const MAX_ANNOUNCEMENTS = 50;

@Injectable()
export class AnnouncementService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly fileUrls: FileUrls,
  ) {}

  async listActive(): Promise<AnnouncementListDto> {
    const rows = await this.db
      .select({
        id: announcements.id,
        title: announcements.title,
        body: announcements.body,
        closingText: announcements.closingText,
        createdAt: announcements.createdAt,
      })
      .from(announcements)
      .where(eq(announcements.active, true))
      .orderBy(desc(announcements.createdAt), desc(announcements.id))
      .limit(MAX_ANNOUNCEMENTS);
    if (rows.length === 0) return [];
    const images = await this.db
      .select({ announcementId: announcementImages.announcementId, storageKey: files.storageKey })
      .from(announcementImages)
      .innerJoin(files, eq(files.id, announcementImages.fileId))
      .where(
        inArray(
          announcementImages.announcementId,
          rows.map((row) => row.id),
        ),
      )
      .orderBy(asc(announcementImages.position));
    return rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      images: images
        .filter((image) => image.announcementId === row.id)
        .map((image) => this.fileUrls.publicUrl(image.storageKey)),
    }));
  }
}
