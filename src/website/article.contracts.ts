import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { language } from '../db/schema/index.js';
import { slugParamsSchema } from './slug.js';

export const articleSummarySchema = z.object({
  slug: z.string(),
  language: z.enum(language.enumValues),
  title: z.string(),
  summary: z.string(),
  coverUrl: z.string().nullable(),
  author: z.object({ firstName: z.string(), lastName: z.string() }),
  publishedAt: z.iso.datetime(),
});

export class ListArticlesDto extends createZodDto(
  paginationQuerySchema.extend({ language: z.enum(language.enumValues).optional() }),
) {}
export class ArticleSlugDto extends createZodDto(slugParamsSchema) {}
export class ArticlePageDto extends createZodDto(pageSchema(articleSummarySchema)) {}
export class ArticleDto extends createZodDto(articleSummarySchema.extend({ body: z.string() })) {}
