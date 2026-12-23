import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const announcementListSchema = z.array(
  z
    .object({
      id: z.uuid(),
      title: z.string(),
      body: z.string(),
      closingText: z.string(),
      createdAt: z.iso.datetime(),
      images: z.array(z.string()),
    })
    .meta({ id: 'AnnouncementDto' }),
);

export class AnnouncementListDto extends createZodDto(announcementListSchema) {}
