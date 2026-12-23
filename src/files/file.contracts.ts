import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import type { Setting } from '../settings/settings.service.js';

// SVG is left out on purpose: it can carry scripts.
export const EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
} as const;
export type MediaType = keyof typeof EXTENSIONS;
export type MediaKind = 'image' | 'video';

export type Visibility = 'public' | 'private';

export const kindOf = (mimeType: string): MediaKind =>
  mimeType.startsWith('video/') ? 'video' : 'image';

const bytes = z.number().int().positive();
export const maxUploadBytes: Setting<Record<MediaKind, number>> = {
  key: 'upload.max_bytes',
  value: z.object({ image: bytes, video: bytes }),
  fallback: { image: 10_000_000, video: 100_000_000 },
};

export class StartUploadDto extends createZodDto(
  z.object({
    mimeType: z
      .enum(Object.keys(EXTENSIONS) as [MediaType, ...MediaType[]])
      .meta({ id: 'UploadMimeType' }),
    sizeBytes: bytes,
    // Private for chat attachments, public for everything shown on a profile.
    visibility: z.enum(['public', 'private']).meta({ id: 'FileVisibility' }).default('public'),
  }),
) {}

// The app sends the bytes to uploadUrl with PUT and exactly these headers.
export class UploadDto extends createZodDto(
  z.object({
    fileId: z.uuid(),
    uploadUrl: z.url(),
    headers: z.object({ 'content-type': z.string() }).meta({ id: 'UploadHeadersDto' }),
    expiresAt: z.iso.datetime(),
  }),
) {}

export class FileIdDto extends createZodDto(z.object({ fileId: z.uuid() })) {}
