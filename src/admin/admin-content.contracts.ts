import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { imageSchema } from '../common/shared.contracts.js';
import { productCategorySchema } from '../shop/product.contracts.js';

export const adminAnnouncementSchema = z
  .object({
    id: z.uuid(),
    title: z.string(),
    body: z.string(),
    closingText: z.string(),
    active: z.boolean(),
    images: z.array(imageSchema),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'AdminAnnouncementDto' });

const fields = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().max(5000),
  closingText: z.string().trim().max(500),
  active: z.boolean(),
  // The whole list, in order: pictures left out are removed.
  imageFileIds: z.array(z.uuid()).max(10),
});

export const adminSettingSchema = z
  .object({
    key: z.string(),
    // Its shape depends on the setting.
    value: z.unknown(),
    isDefault: z.boolean(),
    updatedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'AdminSettingDto' });

export class ListAnnouncementsDto extends createZodDto(
  paginationQuerySchema.extend({ active: z.stringbool().optional() }),
) {}
export class CreateAnnouncementDto extends createZodDto(
  fields.extend({
    body: fields.shape.body.default(''),
    closingText: fields.shape.closingText.default(''),
    active: fields.shape.active.default(true),
    imageFileIds: fields.shape.imageFileIds.default([]),
  }),
) {}
export class UpdateAnnouncementDto extends createZodDto(fields.partial()) {}
export class AnnouncementParamsDto extends createZodDto(z.object({ announcementId: z.uuid() })) {}
export class AdminAnnouncementDto extends createZodDto(adminAnnouncementSchema) {}
export class AdminAnnouncementPageDto extends createZodDto(pageSchema(adminAnnouncementSchema)) {}

export class SettingParamsDto extends createZodDto(z.object({ key: z.string().max(100) })) {}
export class ChangeSettingDto extends createZodDto(z.object({ value: z.unknown() })) {}
export class AdminSettingDto extends createZodDto(adminSettingSchema) {}
export class AdminSettingListDto extends createZodDto(z.array(adminSettingSchema)) {}

export class CategoryParamsDto extends createZodDto(
  z.object({ categoryId: z.coerce.number().int().min(0).max(32_767) }),
) {}
export class CategoryNameDto extends createZodDto(
  z.object({ name: z.string().trim().min(1).max(100) }),
) {}
export class ProductCategoryDto extends createZodDto(productCategorySchema) {}
