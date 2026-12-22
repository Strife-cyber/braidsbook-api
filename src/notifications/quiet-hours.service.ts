import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { dateIn, type Period, wallClockIn } from '../availability/free-times.js';
import { places } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { type Setting, SettingsService } from '../settings/settings.service.js';

type Night = { startHour: number; endHour: number };
export const quietHours: Setting<Night> = {
  key: 'notification.quiet_hours',
  value: z.object({
    startHour: z.number().int().min(18).max(23),
    endHour: z.number().int().min(0).max(12),
  }),
  fallback: { startHour: 22, endHour: 7 },
};

// The night an instant falls in, by the clocks of that timezone; undefined during the day.
export function nightAround(at: Date, timezone: string, night: Night): Period | undefined {
  const toInstant = wallClockIn(timezone);
  const date = dateIn(timezone, at.getTime());
  const hour = (hours: number) => toInstant(date, hours * 60);
  if (at.getTime() < hour(night.endHour)) {
    return { start: hour(night.startHour - 24), end: hour(night.endHour) };
  }
  if (at.getTime() < hour(night.startHour)) return undefined;
  return { start: hour(night.startHour), end: hour(night.endHour + 24) };
}

// Only for what we decide to send at a time of our own. What a person does is told at once.
@Injectable()
export class QuietHours {
  constructor(private readonly settings: SettingsService) {}

  // The next morning, unless that is too late: then the night is disturbed.
  async orMorning(tx: Tx, at: Date, deadline: Date, placeId: string): Promise<Date> {
    const night = await this.nightAt(tx, at, placeId);
    return night && night.end < deadline.getTime() ? new Date(night.end) : at;
  }

  async orEveningBefore(tx: Tx, at: Date, placeId: string): Promise<Date> {
    const night = await this.nightAt(tx, at, placeId);
    return night ? new Date(night.start) : at;
  }

  private async nightAt(tx: Tx, at: Date, placeId: string): Promise<Period | undefined> {
    const [place] = await tx
      .select({ timezone: places.timezone })
      .from(places)
      .where(eq(places.id, placeId));
    return place && nightAround(at, place.timezone, await this.settings.get(quietHours, tx));
  }
}
