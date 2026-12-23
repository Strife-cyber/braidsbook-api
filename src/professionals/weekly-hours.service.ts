import { Inject, Injectable } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import type { OpeningHour } from '../availability/hours.contracts.js';
import { DB, type Db } from '../db/db.module.js';
import { calendarWeeklyHours } from '../db/schema/index.js';

@Injectable()
export class WeeklyHoursService {
  constructor(@Inject(DB) private readonly db: Db) {}

  // Monday first (the order of the enum), times as HH:MM in the timezone of the place.
  async of(calendarId: string): Promise<OpeningHour[]> {
    const rows = await this.db
      .select({
        weekday: calendarWeeklyHours.weekday,
        startTime: calendarWeeklyHours.startTime,
        endTime: calendarWeeklyHours.endTime,
      })
      .from(calendarWeeklyHours)
      .where(eq(calendarWeeklyHours.calendarId, calendarId))
      .orderBy(asc(calendarWeeklyHours.weekday), asc(calendarWeeklyHours.startTime));
    return rows.map((row) => ({
      ...row,
      startTime: row.startTime.slice(0, 5),
      endTime: row.endTime.slice(0, 5),
    }));
  }
}
