import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageSchema, paginationQuerySchema } from '../common/pagination/pagination.js';
import { devicePlatform, notificationKind } from '../db/schema/index.js';

export const notificationSchema = z
  .object({
    id: z.uuid(),
    // What it is about, for choosing the screen to open.
    kind: z.enum(notificationKind.enumValues).meta({ id: 'NotificationKind' }),
    reservationId: z.uuid(),
    title: z.string(),
    body: z.string(),
    // The hairstyle it is about.
    imageUrl: z.string().nullable(),
    createdAt: z.iso.datetime(),
    readAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'NotificationDto' });
export type Notification = z.infer<typeof notificationSchema>;

export class NotificationQueryDto extends createZodDto(paginationQuerySchema) {}
export class NotificationPageDto extends createZodDto(pageSchema(notificationSchema)) {}
export class NotificationParamsDto extends createZodDto(z.object({ notificationId: z.uuid() })) {}
export class UnreadNotificationsDto extends createZodDto(
  z.object({ unreadCount: z.number().int() }),
) {}

const deviceId = z.string().trim().min(1).max(200);
export class DeviceDto extends createZodDto(
  z.object({
    deviceId,
    platform: z.enum(devicePlatform.enumValues).meta({ id: 'DevicePlatform' }),
    pushToken: z.string().trim().min(1).max(4096),
  }),
) {}
export class DeviceParamsDto extends createZodDto(z.object({ deviceId })) {}
