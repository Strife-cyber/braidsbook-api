import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { languageSchema } from '../common/shared.contracts.js';
import { slugParamsSchema } from './slug.js';

export const articleSummarySchema = z
  .object({
    slug: z.string(),
    language: languageSchema,
    title: z.string(),
    summary: z.string(),
    coverUrl: z.string().nullable(),
    author: z.object({ firstName: z.string(), lastName: z.string() }).meta({ id: 'AuthorDto' }),
    publishedAt: z.iso.datetime(),
  })
  .meta({ id: 'ArticleSummaryDto' });

export class ListArticlesDto extends createZodDto(
  paginationQuerySchema.extend({ language: languageSchema.optional() }),
) {}
export class ArticleSlugDto extends createZodDto(slugParamsSchema) {}
export class ArticlePageDto extends createZodDto(pageSchema(articleSummarySchema)) {}
export class ArticleDto extends createZodDto(articleSummarySchema.extend({ body: z.string() })) {}
