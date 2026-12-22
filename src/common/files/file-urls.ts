import { Inject, Injectable } from '@nestjs/common';
import type { Env } from '../../config/env.js';
import { ENV } from '../../db/db.module.js';

// Public pictures only (catalogue, galleries, avatars). Private files need a signed URL instead.
@Injectable()
export class FileUrls {
  private readonly base: string;

  constructor(@Inject(ENV) env: Env) {
    this.base = env.FILES_PUBLIC_URL.replace(/\/+$/, '');
  }

  publicUrl(storageKey: string): string {
    // Imported files keep their old absolute URL as the storage key until they are copied to S3.
    if (/^https?:\/\//i.test(storageKey)) return storageKey;
    return `${this.base}/${storageKey.split('/').map(encodeURIComponent).join('/')}`;
  }
}
