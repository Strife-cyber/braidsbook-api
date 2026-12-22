import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, isNotNull, type SQL } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import { articles, files, userProfiles } from '../db/schema/index.js';
import type { ArticleDto, ArticlePageDto, ListArticlesDto } from './article.contracts.js';

@Injectable()
export class ArticleService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly fileUrls: FileUrls,
  ) {}

  // Latest first, without their text.
  async list({ language, ...page }: ListArticlesDto): Promise<ArticlePageDto> {
    const where = and(
      isNotNull(articles.publishedAt),
      language ? eq(articles.language, language) : undefined,
    );
    const [rows, [counted]] = await Promise.all([
      this.rows(where)
        .orderBy(desc(articles.publishedAt), desc(articles.id))
        .offset(page.offset)
        .limit(page.limit),
      this.db.select({ total: count() }).from(articles).where(where),
    ]);
    const items = rows.map(({ body: _, ...row }) => this.present(row));
    return makePage(items, counted?.total ?? 0, page);
  }

  // A draft answers like an article that does not exist.
  async one(slug: string): Promise<ArticleDto> {
    const [row] = await this.rows(and(eq(articles.slug, slug), isNotNull(articles.publishedAt)));
    if (!row) throw new AppError('common.not_found');
    return this.present(row);
  }

  private rows(where: SQL | undefined) {
    return this.db
      .select({
        slug: articles.slug,
        language: articles.language,
        title: articles.title,
        summary: articles.summary,
        body: articles.body,
        coverKey: files.storageKey,
        author: { firstName: userProfiles.firstName, lastName: userProfiles.lastName },
        publishedAt: articles.publishedAt,
      })
      .from(articles)
      .innerJoin(userProfiles, eq(userProfiles.userId, articles.authorId))
      .leftJoin(files, eq(files.id, articles.coverFileId))
      .where(where);
  }

  private present<T extends { coverKey: string | null; publishedAt: Date | null }>(row: T) {
    const { coverKey, publishedAt, ...rest } = row;
    if (!publishedAt) throw new AppError('common.not_found');
    return {
      ...rest,
      coverUrl: coverKey && this.fileUrls.publicUrl(coverKey),
      publishedAt: publishedAt.toISOString(),
    };
  }
}
