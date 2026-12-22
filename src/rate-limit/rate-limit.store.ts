import { Injectable } from '@nestjs/common';
import { Clock } from '../common/clock/clock.js';
import { RedisService } from '../redis/redis.service.js';
import { type Hit, MemoryWindows } from './memory-windows.js';

// One atomic step, so two instances never both count "the last allowed" request.
const HIT_SCRIPT = `
local now, window = tonumber(ARGV[1]), tonumber(ARGV[2])
local resetsAt = tonumber(redis.call('HGET', KEYS[1], 'resetsAt') or '0')
if resetsAt <= now then
  resetsAt = now + window
  redis.call('HSET', KEYS[1], 'count', 0, 'resetsAt', string.format('%.0f', resetsAt))
  redis.call('PEXPIRE', KEYS[1], window)
end
return { redis.call('HINCRBY', KEYS[1], 'count', 1), resetsAt - now }`;

// Counters shared by all API instances. While Redis is down each instance counts on its own:
// weaker limits for a moment, but never an open door and never a refused sign-in.
@Injectable()
export class RateLimitStore {
  private readonly fallback = new MemoryWindows();

  constructor(
    private readonly clock: Clock,
    private readonly redis: RedisService,
  ) {}

  // Counts one hit; returns the seconds to wait when the limit is exceeded, otherwise 0.
  async hit(key: string, limit: number, windowSeconds: number): Promise<number> {
    const now = this.clock.now().getTime();
    const windowMs = windowSeconds * 1000;
    const { count, resetsInMs } =
      (await this.hitRedis(key, windowMs, now)) ?? this.fallback.hit(key, windowMs, now);
    return count > limit ? Math.ceil(resetsInMs / 1000) : 0;
  }

  private async hitRedis(key: string, windowMs: number, now: number): Promise<Hit | undefined> {
    if (!this.redis.isReady) return undefined;
    try {
      const reply = await this.redis.client.eval(HIT_SCRIPT, {
        keys: [this.redis.key(`rate-limit:${key}`)],
        arguments: [String(now), String(windowMs)],
      });
      const [count, resetsInMs] = reply as [number, number];
      return { count, resetsInMs };
    } catch {
      // The connection itself reports the outage.
      return undefined;
    }
  }
}
