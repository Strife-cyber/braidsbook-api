// Instants in milliseconds; the end is not included.
export type Period = { start: number; end: number };

export type ToInstant = (date: string, minutes: number) => number;

const MINUTE_MS = 60_000;
// The app has always offered one start time an hour.
const STEP_MINUTES = 60;

// Turns a wall-clock time of a timezone into an instant, daylight saving included.
export function wallClockIn(timezone: string): ToInstant {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  });
  const offsetAt = (instant: number) => {
    const part = Object.fromEntries(
      format.formatToParts(instant).map(({ type, value }) => [type, Number(value)]),
    ) as Record<'year' | 'month' | 'day' | 'hour' | 'minute', number>;
    return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute) - instant;
  };
  const known = new Map<number, number>();
  return (date, minutes) => {
    const asUtc = Date.parse(date) + minutes * MINUTE_MS;
    const cached = known.get(asUtc);
    if (cached !== undefined) return cached;
    // Twice, because the offset may change between the first guess and the real instant.
    const instant = asUtc - offsetAt(asUtc - offsetAt(asUtc));
    known.set(asUtc, instant);
    return instant;
  };
}

// en-CA writes dates as 2030-01-07.
export const dateIn = (timezone: string, instant: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(instant);

export const overlaps = (a: Period, b: Period) => a.start < b.end && b.start < a.end;

// Start times at which the whole service fits in a shift, touches no booking and is still to come.
export function freeTimes(
  shifts: Period[],
  busy: Period[],
  durationMinutes: number,
  now: number,
): number[] {
  const duration = durationMinutes * MINUTE_MS;
  const times = new Set<number>();
  for (const shift of shifts) {
    for (
      let start = shift.start;
      start + duration <= shift.end;
      start += STEP_MINUTES * MINUTE_MS
    ) {
      const slot = { start, end: start + duration };
      if (start > now && !busy.some((period) => overlaps(slot, period))) times.add(start);
    }
  }
  return [...times].sort((a, b) => a - b);
}
