import type { INestApplication } from '@nestjs/common';
import { vi } from 'vitest';
import { Clock } from '../../src/common/clock/clock.js';

// Moves the app's clock to about 10:00 UTC today, still running, so a test does not depend on
// whether it runs at night.
export function daytime(app: INestApplication): () => number {
  const start = Date.now();
  const shift = new Date(start).setUTCHours(10, 0, 0, 0) - start;
  const now = () => Date.now() + shift;
  vi.spyOn(app.get(Clock), 'now').mockImplementation(() => new Date(now()));
  return now;
}
