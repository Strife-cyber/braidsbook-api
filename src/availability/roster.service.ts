import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, notInArray, sql } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { DB, type Db } from '../db/db.module.js';
import {
  files,
  hairdressers,
  places,
  reservations,
  salonMembers,
  salons,
  userProfiles,
} from '../db/schema/index.js';
import { SalonAccessService } from '../professionals/salon-access.service.js';
import type { RosterDto, RosterQueryDto } from './roster.contracts.js';
import { loadCalendars, loadTimeOff } from './schedule.queries.js';
import { datesBetween, shiftsOn } from './working-hours.js';

const clockTime = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

// Who of the active team works when, and how busy they are at the salon.
@Injectable()
export class RosterService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: SalonAccessService,
    private readonly fileUrls: FileUrls,
  ) {}

  async read(userId: string, salonId: string, { from, to }: RosterQueryDto): Promise<RosterDto> {
    await this.access.requireActive(userId, salonId);
    const [salon] = await this.db
      .select({ calendarId: salons.calendarId, timezone: places.timezone })
      .from(salons)
      .innerJoin(places, eq(places.id, salons.placeId))
      .where(eq(salons.id, salonId));
    if (!salon) throw new AppError('common.not_found');
    const team = await this.team(salonId);
    const people = team.map((person) => person.id);
    const [calendars, absences, bookings] = await Promise.all([
      loadCalendars(this.db, [salon.calendarId, ...team.map((p) => p.calendarId)], from),
      loadTimeOff(this.db, people, from, to),
      this.bookings(salonId, from, to),
    ]);
    const entry = (person: (typeof team)[number], date: string) => {
      const isAway = absences.some(
        (a) => a.hairdresserId === person.id && a.fromDate <= date && date <= a.toDate,
      );
      const own = calendars.get(person.calendarId);
      const worked = isAway || !own ? [] : shiftsOn(date, own, calendars.get(salon.calendarId));
      const shifts = worked.toSorted((a, b) => a.start - b.start);
      const booked = bookings.find((b) => b.hairdresserId === person.id && b.date === date);
      return {
        hairdresserId: person.id,
        isAway,
        shifts: shifts.map(({ start, end }) => ({
          startTime: clockTime(start),
          endTime: clockTime(end),
        })),
        workingMinutes: shifts.reduce((sum, { start, end }) => sum + end - start, 0),
        bookings: booked?.total ?? 0,
        bookedMinutes: booked?.minutes ?? 0,
      };
    };
    return {
      timezone: salon.timezone,
      hairdressers: team.map(({ calendarId: _, avatarKey, ...person }) => ({
        ...person,
        avatarUrl: avatarKey && this.fileUrls.publicUrl(avatarKey),
      })),
      days: datesBetween(from, to).map((date) => ({
        date,
        entries: team.map((person) => entry(person, date)),
      })),
    };
  }

  private team(salonId: string) {
    return this.db
      .select({
        id: userProfiles.userId,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
        avatarKey: files.storageKey,
        calendarId: hairdressers.calendarId,
      })
      .from(salonMembers)
      .innerJoin(hairdressers, eq(hairdressers.userId, salonMembers.hairdresserId))
      .innerJoin(userProfiles, eq(userProfiles.userId, hairdressers.userId))
      .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
      .where(and(eq(salonMembers.salonId, salonId), eq(salonMembers.status, 'active')))
      .orderBy(asc(userProfiles.firstName), asc(userProfiles.userId));
  }

  // By day on the clock of the salon.
  private bookings(salonId: string, from: string, to: string) {
    const localDate = sql<string>`(${reservations.startsAt} AT TIME ZONE ${places.timezone})::date`;
    return this.db
      .select({
        hairdresserId: reservations.hairdresserId,
        date: sql<string>`${localDate}::text`,
        total: sql<number>`count(*)::int`,
        minutes: sql<number>`sum(${reservations.durationMinutes})::int`,
      })
      .from(reservations)
      .innerJoin(salons, eq(salons.id, reservations.salonId))
      .innerJoin(places, eq(places.id, salons.placeId))
      .where(
        and(
          eq(reservations.salonId, salonId),
          notInArray(reservations.status, ['refused', 'cancelled']),
          sql`${localDate} BETWEEN ${from} AND ${to}`,
        ),
      )
      .groupBy(reservations.hairdresserId, localDate);
  }
}
