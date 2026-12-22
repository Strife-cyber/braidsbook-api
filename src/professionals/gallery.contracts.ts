import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';

export const galleryItemSchema = z.object({
  id: z.uuid(),
  type: z.enum(['image', 'video']),
  url: z.string(),
  mimeType: z.string(),
  uploadedAt: z.iso.datetime(),
});

export class GalleryItemDto extends createZodDto(galleryItemSchema) {}
export class GalleryQueryDto extends createZodDto(paginationQuerySchema) {}
export class GalleryPageDto extends createZodDto(pageSchema(galleryItemSchema)) {}
export class HairdresserMediaParamsDto extends createZodDto(
  z.object({ hairdresserId: z.uuid(), mediaId: z.uuid() }),
) {}
export class SalonMediaParamsDto extends createZodDto(
  z.object({ salonId: z.uuid(), mediaId: z.uuid() }),
) {}
