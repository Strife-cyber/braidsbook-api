import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, isNotNull, isNull, type SQL } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage, type PaginationQuery } from '../common/pagination/pagination.js';
import { contains } from '../db/contains.js';
import { DB, type Db } from '../db/db.module.js';
import { isDbError, UNIQUE_VIOLATION } from '../db/errors.js';
import { articles, files, userProfiles } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { FileService } from '../files/file.service.js';
import type {
  AdminArticleDto,
  AdminArticlePageDto,
  ListAdminArticlesDto,
  SaveArticleDto,
} from './admin-website.contracts.js';
import { AuditService } from './audit.service.js';

@Injectable()
export class AdminArticleService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly fileUrls: FileUrls,
    private readonly files: FileService,
    private readonly audit: AuditService,
  ) {}

  // Last written first, drafts too, without their text.
  async list({
    search,
    language,
    published,
    ...page
  }: ListAdminArticlesDto): Promise<AdminArticlePageDto> {
    const state = published ? isNotNull(articles.publishedAt) : isNull(articles.publishedAt);
    const where = and(
      search ? contains(articles.title, search) : undefined,
      language ? eq(articles.language, language) : undefined,
      published === undefined ? undefined : state,
    );
    const [rows, [counted]] = await Promise.all([
      this.read(where, page),
      this.db.select({ total: count() }).from(articles).where(where),
    ]);
    const items = rows.map(({ body: _, ...row }) => row);
    return makePage(items, counted?.total ?? 0, page);
  }

  async one(id: string): Promise<AdminArticleDto> {
    const [article] = await this.read(eq(articles.id, id), { offset: 0, limit: 1 });
    if (!article) throw new AppError('common.not_found');
    return article;
  }

  async create(actorId: string, input: SaveArticleDto): Promise<AdminArticleDto> {
    const { published, ...fields } = input;
    const id = uuidv7();
    await this.save(async (tx) => {
      if (input.coverFileId) await this.requireCover(actorId, input.coverFileId);
      const publishedAt = published ? this.clock.now() : null;
      await tx.insert(articles).values({ ...fields, id, authorId: actorId, publishedAt });
      await this.record(tx, actorId, id, 'created', input.slug);
    });
    return this.one(id);
  }

  // The author stays, and so does the date of an article that was already public.
  async update(actorId: string, id: string, input: SaveArticleDto): Promise<AdminArticleDto> {
    const { published, ...fields } = input;
    await this.save(async (tx) => {
      const current = await this.lock(tx, id);
      const isNewCover = input.coverFileId !== current.coverFileId;
      if (input.coverFileId && isNewCover) await this.requireCover(actorId, input.coverFileId);
      const publishedAt = published ? (current.publishedAt ?? this.clock.now()) : null;
      await tx
        .update(articles)
        .set({ ...fields, publishedAt })
        .where(eq(articles.id, id));
      if (current.coverFileId && isNewCover) await this.files.release(tx, [current.coverFileId]);
      await this.record(tx, actorId, id, 'changed', input.slug);
    });
    return this.one(id);
  }

  async remove(actorId: string, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const { slug, coverFileId } = await this.lock(tx, id);
      await tx.delete(articles).where(eq(articles.id, id));
      if (coverFileId) await this.files.release(tx, [coverFileId]);
      await this.record(tx, actorId, id, 'deleted', slug);
    });
  }

  private requireCover(actorId: string, fileId: string): Promise<void> {
    return this.files.requireUploaded(actorId, [fileId], ['image']);
  }

  private async lock(tx: Tx, id: string) {
    const [article] = await tx.select().from(articles).where(eq(articles.id, id)).for('update');
    if (!article) throw new AppError('common.not_found');
    return article;
  }

  private async save(work: (tx: Tx) => Promise<void>): Promise<void> {
    try {
      await this.db.transaction(work);
    } catch (error) {
      if (isDbError(error, UNIQUE_VIOLATION)) throw new AppError('website.slug_taken');
      throw error;
    }
  }

  private async read(where: SQL | undefined, page: PaginationQuery): Promise<AdminArticleDto[]> {
    const rows = await this.db
      .select({
        article: articles,
        coverKey: files.storageKey,
        author: { firstName: userProfiles.firstName, lastName: userProfiles.lastName },
      })
      .from(articles)
      .innerJoin(userProfiles, eq(userProfiles.userId, articles.authorId))
      .leftJoin(files, eq(files.id, articles.coverFileId))
      .where(where)
      .orderBy(desc(articles.id))
      .offset(page.offset)
      .limit(page.limit);
    return rows.map(({ article: { authorId: _, publishedAt, ...article }, coverKey, author }) => ({
      ...article,
      author,
      coverUrl: coverKey && this.fileUrls.publicUrl(coverKey),
      publishedAt: publishedAt?.toISOString() ?? null,
    }));
  }

  private record(tx: Tx, actorId: string, id: string, what: string, slug: string) {
    return this.audit.record(tx, {
      actorId,
      action: `article.${what}`,
      entityType: 'article',
      entityId: id,
      details: { slug },
    });
  }
}
