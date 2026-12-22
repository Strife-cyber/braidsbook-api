import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const announcementListSchema = z.array(
  z.object({
    id: z.uuid(),
    title: z.string(),
    body: z.string(),
    closingText: z.string(),
    createdAt: z.iso.datetime(),
    images: z.array(z.string()),
  }),
);

export class AnnouncementListDto extends createZodDto(announcementListSchema) {}
