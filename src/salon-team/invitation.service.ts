import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, gt, inArray, lte } from 'drizzle-orm';
import { z } from 'zod';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage, type PaginationQuery } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import {
  emailInvitations,
  files,
  hairdressers,
  places,
  salonInvitations,
  salonMembers,
  salons,
  userProfiles,
  users,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { placeColumns } from '../geography/place.queries.js';
import { AccountNotices } from '../notifications/account-notice.service.js';
import { isActiveUser } from '../professionals/hairdresser.queries.js';
import { SalonAccessService } from '../professionals/salon-access.service.js';
import { type Setting, SettingsService } from '../settings/settings.service.js';
import type {
  ReceivedInvitationPageDto,
  SentInvitationDto,
  SentInvitationPageDto,
} from './invitation.contracts.js';
import { TeamMemberService } from './team-member.service.js';

export const invitationDays: Setting<number> = {
  key: 'salon.invitation_days',
  value: z.number().int().min(1).max(90),
  fallback: 7,
};

type Target = { salonId: string; hairdresserId: string };

// Only invitations waiting for an answer exist: an answer deletes the row.
@Injectable()
export class InvitationService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly access: SalonAccessService,
    private readonly settings: SettingsService,
    private readonly notices: AccountNotices,
    private readonly members: TeamMemberService,
    private readonly fileUrls: FileUrls,
  ) {}

  async invite(ownerId: string, target: Target): Promise<SentInvitationDto> {
    await this.access.requireOwner(ownerId, target.salonId);
    const now = this.clock.now();
    await this.db.transaction(async (tx) => {
      const [salon] = await tx
        .select({ name: salons.name })
        .from(salons)
        .where(and(eq(salons.id, target.salonId), eq(salons.status, 'active')));
      if (!salon) throw new AppError('auth.forbidden');
      const [person] = await tx
        .select({ id: users.id })
        .from(hairdressers)
        .innerJoin(users, eq(users.id, hairdressers.userId))
        .where(and(eq(users.id, target.hairdresserId), isActiveUser(now)));
      if (!person) throw new AppError('common.not_found');
      await this.requireFree(tx, target.hairdresserId);
      await tx
        .delete(salonInvitations)
        .where(
          and(eq(salonInvitations.salonId, target.salonId), lte(salonInvitations.expiresAt, now)),
        );
      const days = await this.settings.get(invitationDays, tx);
      const expiresAt = new Date(now.getTime() + days * 86_400_000);
      const added = await tx
        .insert(salonInvitations)
        .values({ ...target, invitedBy: ownerId, expiresAt })
        .onConflictDoNothing()
        .returning({ salonId: salonInvitations.salonId });
      if (added.length === 0) throw new AppError('salon.already_invited');
      await this.notices.plan(tx, target.hairdresserId, {
        kind: 'salon_invited',
        name: salon.name,
      });
    });
    const [sent] = await this.sentRows(this.isLive(target));
    if (!sent) throw new AppError('common.not_found');
    return sent;
  }

  async sent(
    ownerId: string,
    salonId: string,
    page: PaginationQuery,
  ): Promise<SentInvitationPageDto> {
    await this.access.requireOwner(ownerId, salonId);
    const where = this.isLive({ salonId });
    const [[counted], items] = await Promise.all([
      this.db.select({ total: count() }).from(salonInvitations).where(where),
      this.sentRows(where, page),
    ]);
    return makePage(items, counted?.total ?? 0, page);
  }

  async withdraw(ownerId: string, target: Target): Promise<void> {
    await this.access.requireOwner(ownerId, target.salonId);
    await this.db.transaction((tx) => this.take(tx, target));
  }

  async received(hairdresserId: string, page: PaginationQuery): Promise<ReceivedInvitationPageDto> {
    const where = and(this.isLive({ hairdresserId }), eq(salons.status, 'active'));
    const [[counted], rows] = await Promise.all([
      this.db
        .select({ total: count() })
        .from(salonInvitations)
        .innerJoin(salons, eq(salons.id, salonInvitations.salonId))
        .where(where),
      this.db
        .select({
          id: salons.id,
          name: salons.name,
          logoKey: files.storageKey,
          place: placeColumns,
          expiresAt: salonInvitations.expiresAt,
        })
        .from(salonInvitations)
        .innerJoin(salons, eq(salons.id, salonInvitations.salonId))
        .innerJoin(places, eq(places.id, salons.placeId))
        .leftJoin(files, eq(files.id, salons.logoFileId))
        .where(where)
        .orderBy(desc(salonInvitations.expiresAt), asc(salons.id))
        .limit(page.limit)
        .offset(page.offset),
    ]);
    const items = rows.map(({ expiresAt, logoKey, ...salon }) => ({
      salon: { ...salon, logoUrl: logoKey && this.fileUrls.publicUrl(logoKey) },
      expiresAt: expiresAt.toISOString(),
    }));
    return makePage(items, counted?.total ?? 0, page);
  }

  async accept(target: Target): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.lockHairdresser(tx, target.hairdresserId);
      await this.take(tx, target);
      await this.join(tx, target);
    });
  }

  // Two salons accepted at once: the second one sees the membership. The access token of a deleted
  // account still works for some minutes.
  async lockHairdresser(tx: Tx, hairdresserId: string): Promise<void> {
    const [hairdresser] = await tx
      .select({ id: hairdressers.userId })
      .from(hairdressers)
      .innerJoin(users, eq(users.id, hairdressers.userId))
      .where(and(eq(hairdressers.userId, hairdresserId), isActiveUser(this.clock.now())))
      .for('no key update');
    if (!hairdresser) throw new AppError('auth.unauthenticated');
  }

  // For whoever has just answered yes, however the salon invited them.
  async join(tx: Tx, target: Target): Promise<void> {
    const { hairdresserId, salonId } = target;
    await this.requireFree(tx, hairdresserId);
    const [salon] = await tx
      .select({ id: salons.id })
      .from(salons)
      .where(and(eq(salons.id, salonId), eq(salons.status, 'active')))
      .for('no key update');
    if (!salon) throw new AppError('common.not_found');
    await this.members.addInvited(tx, target);
    // Else an old one would bring them back after the salon removed them.
    await tx.delete(salonInvitations).where(eq(salonInvitations.hairdresserId, hairdresserId));
    const email = tx.select({ email: users.email }).from(users).where(eq(users.id, hairdresserId));
    await tx.delete(emailInvitations).where(inArray(emailInvitations.email, email));
    await this.tellOwner(tx, target, 'salon_invitation_accepted');
  }

  async decline(target: Target): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.take(tx, target);
      await this.tellOwner(tx, target, 'salon_invitation_declined');
    });
  }

  private async take(tx: Tx, target: Target): Promise<void> {
    const taken = await tx
      .delete(salonInvitations)
      .where(this.isLive(target))
      .returning({ salonId: salonInvitations.salonId });
    if (taken.length === 0) throw new AppError('common.not_found');
  }

  async requireFree(tx: Tx, hairdresserId: string): Promise<void> {
    const [member] = await tx
      .select({ salonId: salonMembers.salonId })
      .from(salonMembers)
      .where(eq(salonMembers.hairdresserId, hairdresserId));
    if (member) throw new AppError('salon.already_in_a_team');
  }

  private isLive({ salonId, hairdresserId }: Partial<Target>) {
    return and(
      salonId ? eq(salonInvitations.salonId, salonId) : undefined,
      hairdresserId ? eq(salonInvitations.hairdresserId, hairdresserId) : undefined,
      gt(salonInvitations.expiresAt, this.clock.now()),
    );
  }

  private async sentRows(
    where: ReturnType<typeof and>,
    page: PaginationQuery = { offset: 0, limit: 1 },
  ): Promise<SentInvitationDto[]> {
    const rows = await this.db
      .select({
        id: userProfiles.userId,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
        avatarKey: files.storageKey,
        expiresAt: salonInvitations.expiresAt,
      })
      .from(salonInvitations)
      .innerJoin(userProfiles, eq(userProfiles.userId, salonInvitations.hairdresserId))
      .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
      .where(where)
      .orderBy(desc(salonInvitations.expiresAt), asc(userProfiles.userId))
      .limit(page.limit)
      .offset(page.offset);
    return rows.map(({ expiresAt, avatarKey, ...person }) => ({
      hairdresser: { ...person, avatarUrl: avatarKey && this.fileUrls.publicUrl(avatarKey) },
      expiresAt: expiresAt.toISOString(),
    }));
  }

  private async tellOwner(
    tx: Tx,
    { salonId, hairdresserId }: Target,
    kind: 'salon_invitation_accepted' | 'salon_invitation_declined',
  ): Promise<void> {
    const [row] = await tx
      .select({
        ownerId: salons.ownerId,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
      })
      .from(salons)
      .innerJoin(userProfiles, eq(userProfiles.userId, hairdresserId))
      .where(eq(salons.id, salonId));
    if (!row) throw new AppError('common.not_found');
    const name = `${row.firstName} ${row.lastName}`.trim();
    await this.notices.plan(tx, row.ownerId, { kind, name });
  }
}
