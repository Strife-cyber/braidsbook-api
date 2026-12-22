import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { datesBetween } from '../../availability/working-hours.js';
import { Clock } from '../../common/clock/clock.js';
import { AppError } from '../../common/errors/app-error.js';
import { FileUrls } from '../../common/files/file-urls.js';
import { DB, type Db } from '../../db/db.module.js';
import { reservations } from '../../db/schema/index.js';
import { SalonAccessService } from '../../professionals/salon-access.service.js';
import type { SalonStatsDto } from './salon-stats.contracts.js';
import {
  dailyActivity,
  ratingByHairdresser,
  revenueByHairdresser,
  settingOf,
  teamWith,
} from './salon-stats.queries.js';
import { numbersOf, rangesOf, type Setting } from './stats-numbers.js';
import { type StatsPeriod, trendPercent } from './stats-period.js';

type Ranges = ReturnType<typeof rangesOf>;

// The numbers of a salon over a period: only bookings made at the salon, for its owner.
@Injectable()
export class SalonStatsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly access: SalonAccessService,
    private readonly fileUrls: FileUrls,
  ) {}

  async of(ownerId: string, salonId: string, type: StatsPeriod): Promise<SalonStatsDto> {
    await this.access.requireOwner(ownerId, salonId);
    const place = await settingOf(this.db, salonId);
    if (!place) throw new AppError('common.not_found');
    const setting = { ...place, now: this.clock.now() };
    const ranges = rangesOf(type, setting);
    const [numbers, timeline, hairdressers] = await Promise.all([
      numbersOf(this.db, eq(reservations.salonId, salonId), setting, ranges),
      this.timeline(salonId, setting, ranges),
      this.hairdressers(salonId, setting, ranges),
    ]);
    return { ...numbers, timeline, hairdressers };
  }

  private async timeline(salonId: string, setting: Setting, { period, range }: Ranges) {
    const scope = eq(reservations.salonId, salonId);
    const days = await dailyActivity(this.db, scope, setting, range);
    const pointOf = (date: string) => (period.type === 'year' ? `${date.slice(0, 7)}-01` : date);
    const points = new Map(
      datesBetween(period.from, period.to).map((date) => [
        pointOf(date),
        { reservations: 0, revenue: 0 },
      ]),
    );
    for (const day of days) {
      const point = points.get(pointOf(day.date));
      if (!point) continue;
      point.reservations += day.reservations;
      point.revenue += day.revenue;
    }
    return [...points].map(([date, point]) => ({
      date,
      reservations: point.reservations,
      revenue: { amount: point.revenue, currency: setting.currency },
    }));
  }

  private async hairdressers(salonId: string, setting: Setting, { range, before }: Ranges) {
    const scope = eq(reservations.salonId, salonId);
    const [current, previous, ratings] = await Promise.all([
      revenueByHairdresser(this.db, scope, setting, range),
      revenueByHairdresser(this.db, scope, setting, before),
      ratingByHairdresser(this.db, scope, range),
    ]);
    const people = await teamWith(
      this.db,
      salonId,
      current.map((row) => row.hairdresserId),
    );
    const money = (amount: number) => ({ amount, currency: setting.currency });
    return people
      .map(({ avatarKey, ...person }) => {
        const of = <T extends { hairdresserId: string }>(rows: T[]) =>
          rows.find((row) => row.hairdresserId === person.id);
        const revenue = of(current)?.revenue ?? 0;
        const earlier = of(previous)?.revenue ?? 0;
        const rating = of(ratings);
        return {
          ...person,
          avatarUrl: avatarKey && this.fileUrls.publicUrl(avatarKey),
          reservations: of(current)?.count ?? 0,
          revenue: money(revenue),
          previousRevenue: money(earlier),
          trendPercent: trendPercent(revenue, earlier),
          rating: { average: rating?.average ?? null, count: rating?.count ?? 0 },
        };
      })
      .sort((a, b) => b.revenue.amount - a.revenue.amount || a.id.localeCompare(b.id));
  }
}
