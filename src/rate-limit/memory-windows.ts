type Window = { count: number; resetsAt: number };

export type Hit = { count: number; resetsInMs: number };

// Fixed-window counters of this process only.
export class MemoryWindows {
  private readonly windows = new Map<string, Window>();

  hit(key: string, windowMs: number, now: number): Hit {
    this.sweep(now);
    let window = this.windows.get(key);
    if (!window || window.resetsAt <= now) {
      window = { count: 0, resetsAt: now + windowMs };
      this.windows.set(key, window);
    }
    window.count += 1;
    return { count: window.count, resetsInMs: window.resetsAt - now };
  }

  private sweep(now: number): void {
    if (this.windows.size < 10_000) return;
    for (const [key, window] of this.windows) {
      if (window.resetsAt <= now) this.windows.delete(key);
    }
  }
}
