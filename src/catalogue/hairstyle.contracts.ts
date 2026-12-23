import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { hairstyleTypeSchema } from '../common/shared.contracts.js';

export const listHairstylesSchema = paginationQuerySchema.extend({
  search: z.string().trim().max(100).optional(),
  type: hairstyleTypeSchema.optional(),
});

export const hairstyleSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    description: z.string(),
    type: hairstyleTypeSchema,
    images: z.array(z.string()),
  })
  .meta({ id: 'HairstyleDto' });

export const hairstylePageSchema = pageSchema(hairstyleSchema);

export class ListHairstylesDto extends createZodDto(listHairstylesSchema) {}
export class HairstylePageDto extends createZodDto(hairstylePageSchema) {}
