import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { paginationQuerySchema } from '../common/pagination/pagination.js';
import { hairstyleType } from '../db/schema/index.js';

export const listHairstylesSchema = paginationQuerySchema.extend({
  search: z.string().trim().max(100).optional(),
  type: z.enum(hairstyleType.enumValues).optional(),
});

export const hairstyleSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  type: z.enum(hairstyleType.enumValues),
  images: z.array(z.string()),
});

export const hairstylePageSchema = z.object({
  items: z.array(hairstyleSchema),
  total: z.number().int(),
  hasNext: z.boolean(),
});

export class ListHairstylesDto extends createZodDto(listHairstylesSchema) {}
export class HairstylePageDto extends createZodDto(hairstylePageSchema) {}
