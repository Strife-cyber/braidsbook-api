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
import { freeTimes } from './free-times.js';
import { ScheduleService } from './schedule.service.js';
import { datesBetween } from './working-hours.js';

const iso = (instant: number) => new Date(instant).toISOString();

type FreeDay = { offer: BookableOffer; date: string; times: number[] };

@Injectable()
export class AvailabilityService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly offers: OfferService,
    private readonly salons: SalonService,
    private readonly schedules: ScheduleService,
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
    const now = this.clock.now().getTime();
    const dates = datesBetween(from, to);
    const schedules = await this.schedules.load(this.db, offers, from, to);
    return schedules.flatMap(({ offer, busy, isFull, shifts }) =>
      dates
        .filter((date) => !isFull(date))
        .map((date) => ({
          offer,
          date,
          times: freeTimes(shifts(date), busy, offer.durationMinutes, now),
        }))
        .filter((day) => day.times.length > 0),
    );
  }
}
