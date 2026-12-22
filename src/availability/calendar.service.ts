import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gte } from 'drizzle-orm';
import { Clock } from '../common/clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import {
  calendarDaysOff,
  calendarSpecialHours,
  calendars,
  calendarWeeklyHours,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { WeeklyHoursService } from '../professionals/weekly-hours.service.js';
import { dateIn } from './free-times.js';
import type { DayHours, WeeklyHours } from './hours.contracts.js';
import type { MyAvailability } from './my-availability.contracts.js';

// The rules of one calendar, of a hairdresser or of a salon. Callers check whose it is.
@Injectable()
export class CalendarService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly weekly: WeeklyHoursService,
    private readonly clock: Clock,
  ) {}

  // From today on, where the calendar is used.
  async present(calendarId: string, timezone: string): Promise<MyAvailability> {
    const today = dateIn(timezone, this.clock.now().getTime());
    return { timezone, ...(await this.read(calendarId, today)) };
  }

  private async read(calendarId: string, from: string): Promise<Omit<MyAvailability, 'timezone'>> {
    const [weeklyHours, daysOff, special] = await Promise.all([
      this.weekly.of(calendarId),
      this.db
        .select({ date: calendarDaysOff.onDate, label: calendarDaysOff.label })
        .from(calendarDaysOff)
        .where(and(eq(calendarDaysOff.calendarId, calendarId), gte(calendarDaysOff.onDate, from)))
        .orderBy(asc(calendarDaysOff.onDate)),
      this.db
        .select()
        .from(calendarSpecialHours)
        .where(
          and(
            eq(calendarSpecialHours.calendarId, calendarId),
            gte(calendarSpecialHours.onDate, from),
          ),
        )
        .orderBy(asc(calendarSpecialHours.onDate), asc(calendarSpecialHours.startTime)),
    ]);
    const byDate = new Map<string, DayHours>();
    for (const { onDate, startTime, endTime } of special) {
      const hours = byDate.get(onDate) ?? [];
      hours.push({ startTime: startTime.slice(0, 5), endTime: endTime.slice(0, 5) });
      byDate.set(onDate, hours);
    }
    const specialHours = [...byDate].map(([date, hours]) => ({ date, hours }));
    return { weeklyHours, daysOff, specialHours };
  }

  // Replaces the whole week.
  async saveWeekly(calendarId: string, hours: WeeklyHours): Promise<void> {
    await this.locked(calendarId, async (tx) => {
      await tx.delete(calendarWeeklyHours).where(eq(calendarWeeklyHours.calendarId, calendarId));
      if (hours.length === 0) return;
      await tx.insert(calendarWeeklyHours).values(hours.map((hour) => ({ ...hour, calendarId })));
    });
  }

  async saveDayOff(calendarId: string, onDate: string, label: string): Promise<void> {
    await this.db
      .insert(calendarDaysOff)
      .values({ calendarId, onDate, label })
      .onConflictDoUpdate({
        target: [calendarDaysOff.calendarId, calendarDaysOff.onDate],
        set: { label },
      });
  }

  async removeDayOff(calendarId: string, onDate: string): Promise<void> {
    await this.db
      .delete(calendarDaysOff)
      .where(and(eq(calendarDaysOff.calendarId, calendarId), eq(calendarDaysOff.onDate, onDate)));
  }

  // Replaces the hours of that date; an empty list goes back to the weekly hours.
  async saveSpecialHours(calendarId: string, onDate: string, hours: DayHours): Promise<void> {
    await this.locked(calendarId, async (tx) => {
      await tx
        .delete(calendarSpecialHours)
        .where(
          and(
            eq(calendarSpecialHours.calendarId, calendarId),
            eq(calendarSpecialHours.onDate, onDate),
          ),
        );
      if (hours.length === 0) return;
      await tx
        .insert(calendarSpecialHours)
        .values(hours.map((hour) => ({ ...hour, calendarId, onDate })));
    });
  }

  // Two saves at once would mix their hours.
  private async locked(calendarId: string, save: (tx: Tx) => Promise<void>): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .select({ id: calendars.id })
        .from(calendars)
        .where(eq(calendars.id, calendarId))
        .for('no key update');
      await save(tx);
    });
  }
}
