import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { hairdressers, places, salonMembers, salons } from '../db/schema/index.js';
import { AccountNotices } from '../notifications/account-notice.service.js';
import { SalonAccessService } from '../professionals/salon-access.service.js';
import { CalendarService } from './calendar.service.js';
import type { MyAvailability } from './my-availability.contracts.js';

type Save = (calendars: CalendarService, calendarId: string) => Promise<void>;
type Member = { salonId: string; hairdresserId: string };

const NOTICE_MINUTES = 15;

// The hours of a salon and of its team, as the owner sets them. Bookings already made stay.
@Injectable()
export class SalonHoursService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: SalonAccessService,
    private readonly calendars: CalendarService,
    private readonly notices: AccountNotices,
  ) {}

  async read(userId: string, salonId: string): Promise<MyAvailability> {
    await this.access.requireActive(userId, salonId);
    const { calendarId, timezone } = await this.salon(salonId);
    return this.calendars.present(calendarId, timezone);
  }

  async change(ownerId: string, salonId: string, save: Save): Promise<MyAvailability> {
    await this.access.requireOwner(ownerId, salonId);
    const { calendarId, timezone } = await this.salon(salonId);
    await save(this.calendars, calendarId);
    return this.calendars.present(calendarId, timezone);
  }

  async readMember(userId: string, member: Member): Promise<MyAvailability> {
    if (userId !== member.hairdresserId) {
      await this.access.requireOwner(userId, member.salonId);
    }
    const [{ timezone }, calendarId] = await Promise.all([
      this.salon(member.salonId),
      this.calendarOf(member),
    ]);
    return this.calendars.present(calendarId, timezone);
  }

  // Many changes in a row make one message.
  async changeMember(ownerId: string, member: Member, save: Save): Promise<MyAvailability> {
    await this.access.requireOwner(ownerId, member.salonId);
    const [{ name, timezone }, calendarId] = await Promise.all([
      this.salon(member.salonId),
      this.calendarOf(member),
    ]);
    await save(this.calendars, calendarId);
    await this.db.transaction((tx) =>
      this.notices.planGrouped(
        tx,
        member.hairdresserId,
        { kind: 'salon_schedule_changed', name },
        NOTICE_MINUTES,
      ),
    );
    return this.calendars.present(calendarId, timezone);
  }

  private async salon(salonId: string) {
    const [salon] = await this.db
      .select({ name: salons.name, calendarId: salons.calendarId, timezone: places.timezone })
      .from(salons)
      .innerJoin(places, eq(places.id, salons.placeId))
      .where(eq(salons.id, salonId));
    if (!salon) throw new AppError('common.not_found');
    return salon;
  }

  // Someone pending or suspended works on their own account: their hours are not the salon's to set.
  private async calendarOf({ salonId, hairdresserId }: Member): Promise<string> {
    const [row] = await this.db
      .select({ calendarId: hairdressers.calendarId })
      .from(salonMembers)
      .innerJoin(hairdressers, eq(hairdressers.userId, salonMembers.hairdresserId))
      .where(
        and(
          eq(salonMembers.salonId, salonId),
          eq(salonMembers.hairdresserId, hairdresserId),
          eq(salonMembers.status, 'active'),
        ),
      );
    if (!row) throw new AppError('common.not_found');
    return row.calendarId;
  }
}
