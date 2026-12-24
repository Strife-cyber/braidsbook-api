import { Inject, Injectable } from '@nestjs/common';
import { and, count, eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import type { CurrentUserData } from '../auth/auth.decorators.js';
import { TimeOffService } from '../availability/time-off.service.js';
import { ChangeReservationService } from '../booking/change-reservation.service.js';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import {
  auditLog,
  hairdressers,
  salonMembers,
  salonServiceHairdressers,
  salonServices,
  salons,
  staffRoles,
  userProfiles,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { AccountNotices } from '../notifications/account-notice.service.js';
import { SalonAccessService } from '../professionals/salon-access.service.js';
import { ServiceProposalService } from '../professionals/service-proposal.service.js';
import type { StaffRole } from '../professionals/staff-roles.js';
import { PlanService } from '../subscriptions/plan.service.js';
import type { ChangeRoleDto, DepartureDto } from './salon-team.contracts.js';
import type { MemberAction } from './team-history.contracts.js';

type Member = { status: (typeof salonMembers.$inferSelect)['status']; role: string };
type Target = { salonId: string; hairdresserId: string };

@Injectable()
export class TeamMemberService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly access: SalonAccessService,
    private readonly plans: PlanService,
    private readonly notices: AccountNotices,
    private readonly bookings: ChangeReservationService,
    private readonly timeOff: TimeOffService,
    private readonly proposals: ServiceProposalService,
  ) {}

  async approve(ownerId: string, target: Target): Promise<void> {
    await this.access.requireOwner(ownerId, target.salonId);
    await this.db.transaction(async (tx) => {
      await this.lock(tx, target, 'pending');
      await this.activate(tx, target);
      await this.giveServices(tx, target);
      await this.record(tx, ownerId, target, 'approved');
      await this.tellMember(tx, target, 'salon_member_approved');
    });
  }

  // Their bookings stay; clients cannot make new ones with them at the salon.
  async suspend(ownerId: string, target: Target): Promise<void> {
    await this.access.requireOwner(ownerId, target.salonId);
    await this.db.transaction(async (tx) => {
      await this.lock(tx, target, 'active');
      await tx.update(salonMembers).set({ status: 'suspended' }).where(this.isMember(target));
      await this.record(tx, ownerId, target, 'suspended');
      await this.tellMember(tx, target, 'salon_member_suspended');
    });
  }

  async reactivate(ownerId: string, target: Target): Promise<void> {
    await this.access.requireOwner(ownerId, target.salonId);
    await this.db.transaction(async (tx) => {
      await this.lock(tx, target, 'suspended');
      await this.activate(tx, target);
      await this.record(tx, ownerId, target, 'reactivated');
      await this.tellMember(tx, target, 'salon_member_reactivated');
    });
  }

  async changeRole(ownerId: string, target: Target, input: ChangeRoleDto): Promise<void> {
    await this.access.requireOwner(ownerId, target.salonId);
    await this.db.transaction(async (tx) => {
      const { role: from } = await this.lock(tx, target);
      if (from === input.role) return;
      const staffRoleId = await this.roleId(tx, input.role);
      await tx.update(salonMembers).set({ staffRoleId }).where(this.isMember(target));
      const details = { from, to: input.role, reason: input.reason };
      await this.record(tx, ownerId, target, 'role_changed', details);
    });
  }

  // For an account the salon has just created: nobody has to agree first.
  async addEmployee(tx: Tx, ownerId: string, target: Target, role: StaffRole): Promise<void> {
    await this.insert(tx, target, role);
    await this.activate(tx, target);
    await this.giveServices(tx, target);
    await this.record(tx, ownerId, target, 'created');
  }

  // They said yes to an invitation of the owner.
  async addInvited(tx: Tx, target: Target): Promise<void> {
    await this.insert(tx, target, 'junior_stylist');
    await this.activate(tx, target, 'salon.team_full');
    await this.giveServices(tx, target);
    await this.record(tx, target.hairdresserId, target, 'joined');
  }

  private async insert(tx: Tx, target: Target, role: StaffRole): Promise<void> {
    const staffRoleId = await this.roleId(tx, role);
    await tx
      .insert(salonMembers)
      .values({ ...target, staffRoleId, status: 'pending', joinedAt: this.clock.now() });
  }

  private async roleId(tx: Tx, name: StaffRole): Promise<number> {
    const [role] = await tx
      .select({ id: staffRoles.id })
      .from(staffRoles)
      .where(eq(staffRoles.name, name));
    if (!role) throw new Error(`staff_roles has no ${name}`);
    return role.id;
  }

  // Also turns down someone who still waits for approval.
  async remove(owner: CurrentUserData, target: Target): Promise<DepartureDto> {
    await this.access.requireOwner(owner.userId, target.salonId);
    return this.db.transaction(async (tx) => {
      const result = await this.end(tx, owner, target, 'removed');
      await this.tellMember(tx, target, 'salon_member_removed');
      return result;
    });
  }

  leave(member: CurrentUserData, salonId: string): Promise<DepartureDto> {
    const target = { salonId, hairdresserId: member.userId };
    return this.db.transaction(async (tx) => {
      const result = await this.end(tx, member, target, 'left');
      const [row] = await tx
        .select({
          ownerId: salons.ownerId,
          name: sql<string>`${userProfiles.firstName} || ' ' || ${userProfiles.lastName}`,
        })
        .from(salons)
        .innerJoin(userProfiles, eq(userProfiles.userId, member.userId))
        .where(eq(salons.id, salonId));
      if (!row) throw new AppError('common.not_found');
      await this.notices.plan(tx, row.ownerId, { kind: 'salon_member_left', name: row.name });
      return result;
    });
  }

  private async end(
    tx: Tx,
    by: CurrentUserData,
    target: Target,
    action: 'removed' | 'left',
  ): Promise<DepartureDto> {
    await this.lock(tx, target);
    await this.proposals.dropAll(tx, target.hairdresserId);
    // What they did at the salon goes with the membership (cascade).
    await tx.delete(salonMembers).where(this.isMember(target));
    await this.timeOff.dropRequests(tx, target.hairdresserId);
    const cancelledReservations = await this.bookings.cancelUpcoming(tx, by, target);
    await this.record(tx, by.userId, target, action, { cancelledReservations });
    return { cancelledReservations };
  }

  // The plan of the owner limits the active team. The salon row makes two approvals take turns.
  private async activate(
    tx: Tx,
    target: Target,
    full: 'plan.limit_reached' | 'salon.team_full' = 'plan.limit_reached',
  ): Promise<void> {
    const [salon] = await tx
      .select({ ownerId: salons.ownerId })
      .from(salons)
      .where(eq(salons.id, target.salonId))
      .for('no key update');
    if (!salon) throw new AppError('common.not_found');
    await tx.update(salonMembers).set({ status: 'active' }).where(this.isMember(target));
    const { limit, active } = await this.seats(tx, salon.ownerId, target.salonId);
    if (active > limit) throw new AppError(full);
  }

  // So that nobody is invited to a full team.
  async requireSeat(tx: Tx, ownerId: string, salonId: string): Promise<void> {
    const { limit, active } = await this.seats(tx, ownerId, salonId);
    if (active >= limit) throw new AppError('plan.limit_reached');
  }

  private async seats(tx: Tx, ownerId: string, salonId: string) {
    const limits = await this.plans.limits(tx, [ownerId], 'team_members');
    const [active] = await tx
      .select({ total: count() })
      .from(salonMembers)
      .where(and(eq(salonMembers.salonId, salonId), eq(salonMembers.status, 'active')));
    return { limit: limits.get(ownerId) ?? Number.POSITIVE_INFINITY, active: active?.total ?? 0 };
  }

  // A new member offers everything the salon does, at its prices, until the owner says otherwise.
  private async giveServices(tx: Tx, { salonId, hairdresserId }: Target): Promise<void> {
    const services = await tx
      .select({
        serviceId: salonServices.id,
        price: salonServices.price,
        durationMinutes: salonServices.durationMinutes,
      })
      .from(salonServices)
      .where(eq(salonServices.salonId, salonId));
    if (services.length === 0) return;
    await tx
      .insert(salonServiceHairdressers)
      .values(services.map((service) => ({ ...service, hairdresserId })))
      .onConflictDoNothing();
  }

  // The same lock as a new booking takes, so none slips in while the member leaves.
  private async lock(tx: Tx, target: Target, expected?: Member['status']): Promise<Member> {
    await tx
      .select({ id: hairdressers.userId })
      .from(hairdressers)
      .where(eq(hairdressers.userId, target.hairdresserId))
      .for('no key update');
    const [member] = await tx
      .select({ status: salonMembers.status, role: staffRoles.name })
      .from(salonMembers)
      .innerJoin(staffRoles, eq(staffRoles.id, salonMembers.staffRoleId))
      .where(this.isMember(target));
    if (!member) throw new AppError('common.not_found');
    if (expected && member.status !== expected) throw new AppError('salon.member_status_conflict');
    return member;
  }

  private isMember({ salonId, hairdresserId }: Target) {
    return and(eq(salonMembers.salonId, salonId), eq(salonMembers.hairdresserId, hairdresserId));
  }

  private async record(
    tx: Tx,
    actorId: string,
    { salonId, hairdresserId }: Target,
    action: MemberAction,
    details: object = {},
  ): Promise<void> {
    await tx.insert(auditLog).values({
      id: uuidv7(),
      actorId,
      action: `salon.member_${action}`,
      entityType: 'salon',
      entityId: salonId,
      details: { hairdresserId, ...details },
      createdAt: this.clock.now(),
    });
  }

  private async tellMember(
    tx: Tx,
    { salonId, hairdresserId }: Target,
    kind:
      | 'salon_member_approved'
      | 'salon_member_suspended'
      | 'salon_member_reactivated'
      | 'salon_member_removed',
  ): Promise<void> {
    const [salon] = await tx
      .select({ name: salons.name })
      .from(salons)
      .where(eq(salons.id, salonId));
    if (salon) await this.notices.plan(tx, hairdresserId, { kind, name: salon.name });
  }
}
