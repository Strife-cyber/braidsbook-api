type Window = { count: number; resetsAt: number };

export type Hit = { count: number; resetsInMs: number };

export const MAX_WINDOWS = 50_000;
const SWEEP_EVERY_MS = 10_000;

// Fixed-window counters of this process only. Their number is limited: a flood of addresses must
// neither fill the memory nor make every request look at all of them.
export class MemoryWindows {
  private readonly windows = new Map<string, Window>();
  private nextSweepAt = 0;

  get size(): number {
    return this.windows.size;
  }

  hit(key: string, windowMs: number, now: number): Hit {
    let window = this.windows.get(key);
    if (!window || window.resetsAt <= now) {
      this.windows.delete(key);
      this.makeRoom(now);
      window = { count: 0, resetsAt: now + windowMs };
      this.windows.set(key, window);
    }
    window.count += 1;
    return { count: window.count, resetsInMs: window.resetsAt - now };
  }

  // The finished ones go first; when there are none, the one that started longest ago.
  private makeRoom(now: number): void {
    if (this.windows.size < MAX_WINDOWS) return;
    if (now >= this.nextSweepAt) {
      this.nextSweepAt = now + SWEEP_EVERY_MS;
      for (const [key, window] of this.windows) {
        if (window.resetsAt <= now) this.windows.delete(key);
      }
    }
    const [oldest] = this.windows.keys();
    if (this.windows.size >= MAX_WINDOWS && oldest !== undefined) this.windows.delete(oldest);
  }
}
