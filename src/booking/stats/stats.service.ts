import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { Clock } from '../../common/clock/clock.js';
import { AppError } from '../../common/errors/app-error.js';
import { DB, type Db } from '../../db/db.module.js';
import { reservations } from '../../db/schema/index.js';
import { WorkplaceService } from '../../professionals/workplace.service.js';
import { PlanService } from '../../subscriptions/plan.service.js';
import type { StatsDto } from './stats.contracts.js';
import { nextAppointments } from './stats.queries.js';
import { numbersOf, rangesOf } from './stats-numbers.js';
import type { StatsPeriod } from './stats-period.js';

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
    const setting = { currency, timezone, now: this.clock.now() };
    const [numbers, upcoming] = await Promise.all([
      numbersOf(this.db, eq(reservations.hairdresserId, who), setting, rangesOf(type, setting)),
      nextAppointments(this.db, who, setting.now),
    ]);
    return {
      ...numbers,
      upcoming: upcoming.map(({ firstName, lastName, startsAt, ...row }) => ({
        ...row,
        startsAt: startsAt.toISOString(),
        clientName: `${firstName} ${lastName}`.trim(),
      })),
    };
  }
}
