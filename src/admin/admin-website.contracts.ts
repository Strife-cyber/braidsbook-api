import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { languageSchema } from '../common/shared.contracts.js';
import { articleSummarySchema } from '../website/article.contracts.js';
import { citySchema } from '../website/city.contracts.js';
import { slugSchema } from '../website/slug.js';

const introSchema = z.string().trim().min(1).max(5000).nullable();

// Every change sends the whole object.
const cityFields = z
  .object({
    slug: slugSchema,
    name: z.string().trim().min(1).max(120),
    region: z.string().trim().max(120).default(''),
    countryCode: z
      .string()
      .length(2)
      .transform((value) => value.toUpperCase()),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    radiusKm: z.number().int().min(1).max(200),
    imageFileId: z.uuid().nullable().default(null),
    intros: z.object({ fr: introSchema, en: introSchema }).meta({ id: 'CityIntrosInputDto' }),
    published: z.boolean().default(false),
  })
  // Its own text is what makes a page different from the one of the next city.
  .refine(({ published, intros }) => !published || (intros.fr && intros.en), {
    path: ['intros'],
    message: 'both texts are needed to publish',
  });

export const adminCitySchema = citySchema
  .extend({
    id: z.uuid(),
    imageFileId: z.uuid().nullable(),
    intros: z
      .object({ fr: z.string().nullable(), en: z.string().nullable() })
      .meta({ id: 'AdminCityIntrosDto' }),
    published: z.boolean(),
  })
  .meta({ id: 'AdminCityDto' });

const articleFields = z.object({
  slug: slugSchema,
  language: languageSchema,
  title: z.string().trim().min(1).max(200),
  summary: z.string().trim().min(1).max(500),
  body: z.string().trim().min(1).max(100_000),
  coverFileId: z.uuid().nullable().default(null),
  published: z.boolean().default(false),
});

export const adminArticleSchema = articleSummarySchema
  .extend({
    id: z.uuid(),
    coverFileId: z.uuid().nullable(),
    // Null: a draft.
    publishedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'AdminArticleSummaryDto' });

export class SaveCityDto extends createZodDto(cityFields) {}
export class CityParamsDto extends createZodDto(z.object({ cityId: z.uuid() })) {}
export class AdminCityDto extends createZodDto(adminCitySchema) {}
export class AdminCityListDto extends createZodDto(z.array(adminCitySchema)) {}

export class ListAdminArticlesDto extends createZodDto(
  paginationQuerySchema.extend({
    search: z.string().trim().min(1).max(100).optional(),
    language: languageSchema.optional(),
    published: z.stringbool().optional(),
  }),
) {}
export class SaveArticleDto extends createZodDto(articleFields) {}
export class ArticleParamsDto extends createZodDto(z.object({ articleId: z.uuid() })) {}
export class AdminArticlePageDto extends createZodDto(pageSchema(adminArticleSchema)) {}
export class AdminArticleDto extends createZodDto(
  adminArticleSchema.extend({ body: z.string() }),
) {}
