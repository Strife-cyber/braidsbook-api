import { Inject, Injectable } from '@nestjs/common';
import { and, count, eq } from 'drizzle-orm';
import type { CurrentUserData } from '../auth/auth.decorators.js';
import { dateIn, wallClockIn } from '../availability/free-times.js';
import { periodAround } from '../booking/stats/stats-period.js';
import { Clock } from '../common/clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import {
  hairdresserPhotos,
  hairdresserServices,
  salonMembers,
  salonPhotos,
  salonServices,
  salons,
} from '../db/schema/index.js';
import { WorkplaceService } from '../professionals/workplace.service.js';
import { BookingQuotaService } from './booking-quota.service.js';
import type { PlanUsageDto, Usage } from './plan.contracts.js';
import { PlanService, type Resource } from './plan.service.js';

// What is used of each limit, counted as the limits are enforced, so the app can warn before a
// refusal.
@Injectable()
export class PlanUsageService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly plans: PlanService,
    private readonly quota: BookingQuotaService,
    private readonly workplaces: WorkplaceService,
  ) {}

  of({ userId, role }: CurrentUserData): Promise<PlanUsageDto> {
    return role === 'salon_owner' ? this.ofOwner(userId) : this.ofHairdresser(userId);
  }

  // In a salon, the plan of its owner sets the bookings and photos; services of one's own follow
  // one's own plan.
  private async ofHairdresser(userId: string): Promise<PlanUsageDto> {
    const { planOwnerId, timezone } = await this.workplaces.of(userId);
    const today = dateIn(timezone, this.clock.now().getTime());
    const nextMonth = periodAround('month', today).next;
    const [plan, bookings, [services], [photos]] = await Promise.all([
      this.planOf(planOwnerId),
      this.quota.usedIn(this.db, userId, today.slice(0, 7)),
      this.db
        .select({ total: count() })
        .from(hairdresserServices)
        .where(eq(hairdresserServices.hairdresserId, userId)),
      this.db
        .select({ total: count() })
        .from(hairdresserPhotos)
        .where(eq(hairdresserPhotos.hairdresserId, userId)),
    ]);
    return {
      ...plan,
      limits: {
        monthlyReservations: {
          ...(await this.usage(planOwnerId, 'monthly_reservations', bookings)),
          resetsAt: new Date(wallClockIn(timezone)(nextMonth, 0)).toISOString(),
        },
        services: await this.usage(userId, 'services', services?.total ?? 0),
        photos: await this.usage(planOwnerId, 'photos', photos?.total ?? 0),
        teamMembers: null,
      },
    };
  }

  private async ofOwner(ownerId: string): Promise<PlanUsageDto> {
    const mine = eq(salons.ownerId, ownerId);
    const [plan, [services], [photos], [members]] = await Promise.all([
      this.planOf(ownerId),
      this.db
        .select({ total: count() })
        .from(salonServices)
        .innerJoin(salons, eq(salons.id, salonServices.salonId))
        .where(mine),
      this.db
        .select({ total: count() })
        .from(salonPhotos)
        .innerJoin(salons, eq(salons.id, salonPhotos.salonId))
        .where(mine),
      this.db
        .select({ total: count() })
        .from(salonMembers)
        .innerJoin(salons, eq(salons.id, salonMembers.salonId))
        .where(and(mine, eq(salonMembers.status, 'active'))),
    ]);
    return {
      ...plan,
      limits: {
        monthlyReservations: null,
        services: await this.usage(ownerId, 'services', services?.total ?? 0),
        photos: await this.usage(ownerId, 'photos', photos?.total ?? 0),
        teamMembers: await this.usage(ownerId, 'team_members', members?.total ?? 0),
      },
    };
  }

  private async planOf(ownerId: string) {
    const [plan, isPaid] = await Promise.all([
      this.plans.codeOf(this.db, ownerId),
      this.plans.isPaid(this.db, ownerId),
    ]);
    return { plan, isPaid };
  }

  private async usage(ownerId: string, resource: Resource, used: number): Promise<Usage> {
    const max = (await this.plans.limits(this.db, [ownerId], resource)).get(ownerId) ?? null;
    return { used, max, remaining: max === null ? null : Math.max(0, max - used) };
  }
}
