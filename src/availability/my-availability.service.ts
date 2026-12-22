import { Injectable } from '@nestjs/common';
import { WorkplaceService } from '../professionals/workplace.service.js';
import { CalendarService } from './calendar.service.js';
import type { MyAvailability } from './my-availability.contracts.js';

// Works on the caller's own calendar. Bookings already made are never touched.
@Injectable()
export class MyAvailabilityService {
  constructor(
    private readonly workplaces: WorkplaceService,
    private readonly calendars: CalendarService,
  ) {}

  async read(hairdresserId: string): Promise<MyAvailability> {
    const { calendarId, timezone } = await this.workplaces.of(hairdresserId);
    return this.calendars.present(calendarId, timezone);
  }

  async change(
    hairdresserId: string,
    save: (calendars: CalendarService, calendarId: string) => Promise<void>,
  ): Promise<MyAvailability> {
    const { calendarId, timezone } = await this.workplaces.of(hairdresserId);
    await save(this.calendars, calendarId);
    return this.calendars.present(calendarId, timezone);
  }
}
