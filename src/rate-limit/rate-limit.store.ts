import { Injectable } from '@nestjs/common';
import { Clock } from '../common/clock/clock.js';

type Window = { count: number; resetsAt: number };

// Fixed-window counters in memory: right for one API instance behind one proxy.
@Injectable()
export class RateLimitStore {
  private readonly windows = new Map<string, Window>();

  constructor(private readonly clock: Clock) {}

  // Counts one hit; returns the seconds to wait when the limit is exceeded, otherwise 0.
  hit(key: string, limit: number, windowSeconds: number): number {
    const now = this.clock.now().getTime();
    this.sweep(now);
    let window = this.windows.get(key);
    if (!window || window.resetsAt <= now) {
      window = { count: 0, resetsAt: now + windowSeconds * 1000 };
      this.windows.set(key, window);
    }
    window.count += 1;
    return window.count > limit ? Math.ceil((window.resetsAt - now) / 1000) : 0;
  }

  private sweep(now: number): void {
    if (this.windows.size < 10_000) return;
    for (const [key, window] of this.windows) {
      if (window.resetsAt <= now) this.windows.delete(key);
    }
  }
}
