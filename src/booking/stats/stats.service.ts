import { Inject, Injectable } from '@nestjs/common';
import { dateIn, wallClockIn } from '../../availability/free-times.js';
import { Clock } from '../../common/clock/clock.js';
import { AppError } from '../../common/errors/app-error.js';
import { DB, type Db } from '../../db/db.module.js';
import { reservationStatus } from '../../db/schema/index.js';
import { WorkplaceService } from '../../professionals/workplace.service.js';
import { PlanService } from '../../subscriptions/plan.service.js';
import type { StatsDto } from './stats.contracts.js';
import {
  clientsOf,
  countByStatus,
  nextAppointments,
  ratingIn,
  revenueOf,
  topServices,
} from './stats.queries.js';
import { periodAround, type StatsPeriod, trendPercent } from './stats-period.js';

@Injectable()
export class StatsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly workplaces: WorkplaceService,
    private readonly plans: PlanService,
  ) {}

  // The caller's own numbers, for paid plans. Days follow the timezone of where they work.
  async of(who: string, type: StatsPeriod): Promise<StatsDto> {
    const { currency, timezone, planOwnerId } = await this.workplaces.of(who);
    if (!(await this.plans.isPaid(this.db, planOwnerId))) {
      throw new AppError('plan.upgrade_required');
    }
    const now = this.clock.now();
    const { from, to, next, previousFrom } = periodAround(type, dateIn(timezone, now.getTime()));
    const toInstant = wallClockIn(timezone);
    const midnight = (date: string) => new Date(toInstant(date, 0));
    const range = { from: midnight(from), until: midnight(next) };
    const before = { from: midnight(previousFrom), until: range.from };
    const [revenue, previous, statuses, clients, rating, top, upcoming] = await Promise.all([
      revenueOf(this.db, who, now, currency, range),
      revenueOf(this.db, who, now, currency, before),
      countByStatus(this.db, who, range),
      clientsOf(this.db, who, now, range),
      ratingIn(this.db, who, range),
      topServices(this.db, who, now, currency, range),
      nextAppointments(this.db, who, now),
    ]);
    const money = (amount: number) => ({ amount, currency });
    const countOf = (status: string) => statuses.find((row) => row.status === status)?.total ?? 0;
    return {
      period: { type, from, to },
      revenue: {
        total: money(revenue),
        previous: money(previous),
        trendPercent: trendPercent(revenue, previous),
      },
      reservations: {
        total: statuses.reduce((sum, row) => sum + row.total, 0),
        byStatus: Object.fromEntries(
          reservationStatus.enumValues.map((status) => [status, countOf(status)]),
        ) as StatsDto['reservations']['byStatus'],
      },
      clients,
      rating,
      topServices: top.map((row) => ({ ...row, revenue: money(row.revenue) })),
      upcoming: upcoming.map(({ firstName, lastName, startsAt, ...row }) => ({
        ...row,
        startsAt: startsAt.toISOString(),
        clientName: `${firstName} ${lastName}`.trim(),
      })),
    };
  }
}
