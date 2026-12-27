import { Injectable } from '@nestjs/common';
import { Clock } from '../common/clock/clock.js';
import type { Db } from '../db/db.module.js';
import type { Tx } from '../db/tx.js';
import type { BookableOffer } from '../professionals/offer.service.js';
import { BookingQuotaService } from '../subscriptions/booking-quota.service.js';
import { dateIn, overlaps, type Period, type ToInstant, wallClockIn } from './free-times.js';
import { loadBusy, loadCalendars, loadTimeOff } from './schedule.queries.js';
import { longestShift, shiftsOn } from './working-hours.js';

const HOUR_MS = 3_600_000;

// One hairdresser's working periods and bookings. A date is full when its month is at the plan limit.
export type Schedule = {
  offer: BookableOffer;
  busy: Period[];
  isFull: (date: string) => boolean;
  shifts: (date: string) => Period[];
};

export type SlotCheck = {
  offer: BookableOffer;
  state: 'free' | 'closed' | 'busy' | 'full';
  bookingsThatDay: number;
};

@Injectable()
export class ScheduleService {
  constructor(
    private readonly clock: Clock,
    private readonly quota: BookingQuotaService,
  ) {}

  async load(
    db: Db | Tx,
    offers: BookableOffer[],
    from: string,
    to: string,
    ignoredReservationId?: string,
  ): Promise<Schedule[]> {
    if (offers.length === 0) return [];
    const people = offers.map((offer) => offer.hairdresserId);
    const calendarIds = offers.flatMap((offer) =>
      offer.salonCalendarId ? [offer.calendarId, offer.salonCalendarId] : [offer.calendarId],
    );
    // These dates anywhere in the world: timezones go from UTC+14 to UTC-12.
    const range = {
      start: Date.parse(from) - 14 * HOUR_MS,
      end: Date.parse(to) + (24 + 12) * HOUR_MS,
    };
    const [calendars, absences, busy, fullMonths] = await Promise.all([
      loadCalendars(db, [...new Set(calendarIds)], from),
      loadTimeOff(db, people, from, to),
      loadBusy(db, people, range, ignoredReservationId),
      this.quota.fullMonths(db, offers),
    ]);
    const clocks = new Map<string, ToInstant>();
    return offers.flatMap((offer) => {
      const own = calendars.get(offer.calendarId);
      if (!own) return [];
      const salon = offer.salonCalendarId ? calendars.get(offer.salonCalendarId) : undefined;
      const at = clocks.get(offer.timezone) ?? wallClockIn(offer.timezone);
      clocks.set(offer.timezone, at);
      const away = absences.filter((absence) => absence.hairdresserId === offer.hairdresserId);
      const isAway = (date: string) => away.some((a) => a.fromDate <= date && date <= a.toDate);
      return {
        offer,
        busy: busy.get(offer.hairdresserId) ?? [],
        isFull: (date) => fullMonths.get(offer.hairdresserId)?.has(date.slice(0, 7)) ?? false,
        shifts: (date) =>
          isAway(date)
            ? []
            : shiftsOn(date, own, salon).map((shift) => ({
                start: at(date, shift.start),
                end: at(date, shift.end),
              })),
      };
    });
  }

  // Leaves out the services that are longer than every working period. Bookings are not looked at.
  async thatFit<
    O extends Pick<
      BookableOffer,
      'calendarId' | 'salonCalendarId' | 'timezone' | 'durationMinutes'
    >,
  >(db: Db | Tx, offers: O[]): Promise<O[]> {
    const now = this.clock.now().getTime();
    // The earliest date it still is somewhere: UTC-12.
    const from = new Date(now - 12 * HOUR_MS).toISOString().slice(0, 10);
    const ids = offers.flatMap(({ calendarId, salonCalendarId }) =>
      salonCalendarId ? [calendarId, salonCalendarId] : [calendarId],
    );
    const calendars = await loadCalendars(db, [...new Set(ids)], from);
    const zones = new Map(
      [...new Set(offers.map(({ timezone }) => timezone))].map((timezone) => [
        timezone,
        { today: dateIn(timezone, now), at: wallClockIn(timezone) },
      ]),
    );
    return offers.filter(({ calendarId, salonCalendarId, timezone, durationMinutes }) => {
      const zone = zones.get(timezone);
      const own = calendars.get(calendarId);
      const salon = salonCalendarId ? calendars.get(salonCalendarId) : undefined;
      if (!own || !zone) return false;
      return durationMinutes <= longestShift(zone.today, zone.at, own, salon);
    });
  }

  // Can each of them take a booking that starts exactly then? A booking being moved ignores itself.
  async check(
    db: Db | Tx,
    offers: BookableOffer[],
    startsAt: Date,
    ignoredReservationId?: string,
  ): Promise<SlotCheck[]> {
    const start = startsAt.getTime();
    const day = (offset: number) =>
      new Date(start + offset * 24 * HOUR_MS).toISOString().slice(0, 10);
    const schedules = await this.load(db, offers, day(-1), day(1), ignoredReservationId);
    const isPast = start <= this.clock.now().getTime();
    return schedules.map(({ offer, busy, isFull, shifts }) => {
      const date = dateIn(offer.timezone, start);
      const slot = { start, end: start + offer.durationMinutes * 60_000 };
      const isOpen = shifts(date).some((s) => s.start <= slot.start && slot.end <= s.end);
      let state: SlotCheck['state'] = 'free';
      if (isPast || !isOpen) state = 'closed';
      else if (busy.some((period) => overlaps(slot, period))) state = 'busy';
      else if (isFull(date)) state = 'full';
      const bookingsThatDay = busy.filter((p) => dateIn(offer.timezone, p.start) === date).length;
      return { offer, state, bookingsThatDay };
    });
  }
}
