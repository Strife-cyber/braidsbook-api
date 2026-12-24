import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { moneySchema } from '../common/money/money.js';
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

export const listUsualPricesSchema = z.object({
  countryCode: z
    .string()
    .length(2)
    .transform((value) => value.toUpperCase()),
});

// Hairstyles nobody offers in that country are left out.
export const usualPriceListSchema = z.array(
  z
    .object({ hairstyleId: z.uuid(), price: moneySchema, durationMinutes: z.number().int() })
    .meta({ id: 'UsualPriceDto' }),
);

export class ListUsualPricesDto extends createZodDto(listUsualPricesSchema) {}
export class UsualPriceListDto extends createZodDto(usualPriceListSchema) {}
export class ListHairstylesDto extends createZodDto(listHairstylesSchema) {}
export class HairstylePageDto extends createZodDto(hairstylePageSchema) {}
