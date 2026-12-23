import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { personNameSchema } from '../common/shared.contracts.js';

export const listReviewsSchema = paginationQuerySchema.extend({
  rating: z.coerce.number().int().min(1).max(5).optional(),
});

export const listSalonReviewsSchema = listReviewsSchema.extend({
  hairdresserId: z.uuid().optional(),
  hasReply: z.stringbool().optional(),
});

export const reviewSchema = z
  .object({
    id: z.uuid(),
    rating: z.number().int(),
    comment: z.string(),
    createdAt: z.iso.datetime(),
    client: z
      .object({
        firstName: z.string(),
        lastName: z.string(),
        avatarUrl: z.string().nullable(),
      })
      .meta({ id: 'ReviewClientDto' }),
    hairdresser: personNameSchema,
    hairstyleName: z.string(),
    reply: z
      .object({ body: z.string(), repliedAt: z.iso.datetime() })
      .meta({ id: 'ReviewReplyDto' })
      .nullable(),
  })
  .meta({ id: 'ReviewDto' });

export const reviewSummarySchema = z.object({
  average: z.number().nullable(),
  total: z.number().int(),
  distribution: z
    .object({
      1: z.number().int(),
      2: z.number().int(),
      3: z.number().int(),
      4: z.number().int(),
      5: z.number().int(),
    })
    .meta({ id: 'RatingDistributionDto' }),
});

export class WriteReviewDto extends createZodDto(
  z.object({
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().max(2000).default(''),
  }),
) {}
export class ReviewDto extends createZodDto(reviewSchema) {}
export class ListReviewsDto extends createZodDto(listReviewsSchema) {}
export class ListSalonReviewsDto extends createZodDto(listSalonReviewsSchema) {}
export class ReplyDto extends createZodDto(
  z.object({ body: z.string().trim().min(1).max(2000) }),
) {}
export class SalonReviewParamsDto extends createZodDto(
  z.object({ salonId: z.uuid(), reviewId: z.uuid() }),
) {}
export class ReviewPageDto extends createZodDto(pageSchema(reviewSchema)) {}
export class ReviewSummaryDto extends createZodDto(reviewSummarySchema) {}
