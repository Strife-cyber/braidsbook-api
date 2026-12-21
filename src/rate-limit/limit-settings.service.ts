import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { Clock } from '../common/clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import { settings } from '../db/schema/index.js';
import {
  FALLBACK_LIMITS,
  type Limit,
  limitSchema,
  type RateLimitPolicy,
  settingKey,
} from './rate-limit.policies.js';

const CACHE_MS = 30_000;

@Injectable()
export class LimitSettingsService {
  private readonly cache = new Map<RateLimitPolicy, { limit: Limit; loadedAt: number }>();

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  async get(policy: RateLimitPolicy): Promise<Limit> {
    const now = this.clock.now().getTime();
    const cached = this.cache.get(policy);
    if (cached && now - cached.loadedAt < CACHE_MS) return cached.limit;

    const [row] = await this.db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, settingKey(policy)));
    const parsed = limitSchema.safeParse(row?.value);
    const limit = parsed.success ? parsed.data : FALLBACK_LIMITS[policy];
    this.cache.set(policy, { limit, loadedAt: now });
    return limit;
  }
}
