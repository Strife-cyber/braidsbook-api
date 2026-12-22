import { Inject, Injectable } from '@nestjs/common';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { type BookableOffer, OfferService } from '../professionals/offer.service.js';
import { SalonService } from '../professionals/salon.service.js';
import type {
  AvailabilityDto,
  AvailabilityQueryDto,
  SalonAvailabilityDto,
  SalonAvailabilityQueryDto,
} from './availability.contracts.js';
import { freeTimes, type ToInstant, wallClockIn } from './free-times.js';
import { loadBusy, loadCalendars, loadTimeOff } from './schedule.queries.js';
import { datesBetween, shiftsOn } from './working-hours.js';

const HOUR_MS = 3_600_000;
const iso = (instant: number) => new Date(instant).toISOString();

type FreeDay = { offer: BookableOffer; date: string; times: number[] };

@Injectable()
export class AvailabilityService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly offers: OfferService,
    private readonly salons: SalonService,
  ) {}

  async ofHairdresser(
    hairdresserId: string,
    query: AvailabilityQueryDto,
  ): Promise<AvailabilityDto> {
    const [offer] = await this.offers.find({ hairdresserId, hairstyleId: query.hairstyleId });
    if (!offer) throw new AppError('common.not_found');
    const days = await this.freeDays([offer], query.from, query.to);
    return {
      timezone: offer.timezone,
      durationMinutes: offer.durationMinutes,
      days: days.map(({ date, times }) => ({ date, times: times.map(iso) })),
    };
  }

  // Every time at which someone of the team is free, with who.
  async ofSalon(salonId: string, query: SalonAvailabilityQueryDto): Promise<SalonAvailabilityDto> {
    const timezone = await this.salons.timezoneOf(salonId);
    const { from, to, ...wanted } = query;
    const days = new Map<string, Map<number, string[]>>();
    for (const free of await this.freeDays(
      await this.offers.find({ salonId, ...wanted }),
      from,
      to,
    )) {
      const times = days.get(free.date) ?? new Map<number, string[]>();
      for (const time of free.times) {
        times.set(time, [...(times.get(time) ?? []), free.offer.hairdresserId]);
      }
      days.set(free.date, times);
    }
    return {
      timezone,
      days: [...days]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, times]) => ({
          date,
          times: [...times]
            .sort(([a], [b]) => a - b)
            .map(([time, hairdresserIds]) => ({ startsAt: iso(time), hairdresserIds })),
        })),
    };
  }

  private async freeDays(offers: BookableOffer[], from: string, to: string): Promise<FreeDay[]> {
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
    const [calendars, absences, busy] = await Promise.all([
      loadCalendars(this.db, [...new Set(calendarIds)], from),
      loadTimeOff(this.db, people, from, to),
      loadBusy(this.db, people, range),
    ]);
    const now = this.clock.now().getTime();
    const clocks = new Map<string, ToInstant>();
    return offers.flatMap((offer) => {
      const own = calendars.get(offer.calendarId);
      if (!own) return [];
      const salon = offer.salonCalendarId ? calendars.get(offer.salonCalendarId) : undefined;
      const at = clocks.get(offer.timezone) ?? wallClockIn(offer.timezone);
      clocks.set(offer.timezone, at);
      const away = absences.filter((absence) => absence.hairdresserId === offer.hairdresserId);
      return datesBetween(from, to)
        .filter((date) => !away.some((a) => a.fromDate <= date && date <= a.toDate))
        .map((date) => {
          const shifts = shiftsOn(date, own, salon).map((shift) => ({
            start: at(date, shift.start),
            end: at(date, shift.end),
          }));
          const taken = busy.get(offer.hairdresserId) ?? [];
          return { offer, date, times: freeTimes(shifts, taken, offer.durationMinutes, now) };
        })
        .filter((day) => day.times.length > 0);
    });
  }
}
