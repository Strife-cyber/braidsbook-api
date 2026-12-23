import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { personSchema } from '../common/shared.contracts.js';

export const productReviewSchema = z
  .object({
    rating: z.number().int(),
    comment: z.string(),
    createdAt: z.iso.datetime(),
    // Empty names: the account was deleted.
    author: personSchema,
  })
  .meta({ id: 'ProductReviewDto' });

export class WriteProductReviewDto extends createZodDto(
  z.object({
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().max(1000).default(''),
  }),
) {}
export class ShopPageQueryDto extends createZodDto(paginationQuerySchema) {}
export class ProductReviewDto extends createZodDto(productReviewSchema) {}
export class ProductReviewPageDto extends createZodDto(pageSchema(productReviewSchema)) {}
