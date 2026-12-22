import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import { DB, type Db } from '../db/db.module.js';
import { settings } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';

export type Setting<T> = { key: string; value: z.ZodType<T>; fallback: T };

@Injectable()
export class SettingsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  // The fallback applies while the table has no valid value.
  async get<T>(setting: Setting<T>, db: Db | Tx = this.db): Promise<T> {
    const [row] = await db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, setting.key));
    const parsed = setting.value.safeParse(row?.value);
    return parsed.success ? parsed.data : setting.fallback;
  }
}
