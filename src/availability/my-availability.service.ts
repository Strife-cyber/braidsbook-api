import { Injectable } from '@nestjs/common';
import { Clock } from '../common/clock/clock.js';
import { type Workplace, WorkplaceService } from '../professionals/workplace.service.js';
import { CalendarService } from './calendar.service.js';
import { dateIn } from './free-times.js';
import type { MyAvailability } from './my-availability.contracts.js';

// Works on the caller's own calendar. Bookings already made are never touched.
@Injectable()
export class MyAvailabilityService {
  constructor(
    private readonly clock: Clock,
    private readonly workplaces: WorkplaceService,
    private readonly calendars: CalendarService,
  ) {}

  async read(hairdresserId: string): Promise<MyAvailability> {
    return this.present(await this.workplaces.of(hairdresserId));
  }

  async change(
    hairdresserId: string,
    save: (calendars: CalendarService, calendarId: string) => Promise<void>,
  ): Promise<MyAvailability> {
    const workplace = await this.workplaces.of(hairdresserId);
    await save(this.calendars, workplace.calendarId);
    return this.present(workplace);
  }

  private async present({ calendarId, timezone }: Workplace): Promise<MyAvailability> {
    const today = dateIn(timezone, this.clock.now().getTime());
    return { timezone, ...(await this.calendars.read(calendarId, today)) };
  }
}
