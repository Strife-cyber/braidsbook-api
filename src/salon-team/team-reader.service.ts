import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, gt, inArray, type SQL, sql } from 'drizzle-orm';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage } from '../common/pagination/pagination.js';
import { contains } from '../db/contains.js';
import { DB, type Db } from '../db/db.module.js';
import {
  files,
  hairdressers,
  hairstyles,
  reservations,
  salonMembers,
  salonServiceHairdressers,
  salonServices,
  staffRoles,
  userProfiles,
  users,
} from '../db/schema/index.js';
import { hairdresserRating } from '../professionals/hairdresser.queries.js';
import { SalonAccessService } from '../professionals/salon-access.service.js';
import type { StaffRole } from '../professionals/staff-roles.js';
import type { ListTeamDto, TeamMemberDto, TeamPageDto } from './salon-team.contracts.js';

const fullName = sql`${userProfiles.firstName} || ' ' || ${userProfiles.lastName}`;

@Injectable()
export class TeamReader {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly access: SalonAccessService,
    private readonly fileUrls: FileUrls,
  ) {}

  async list(viewerId: string, salonId: string, query: ListTeamDto): Promise<TeamPageDto> {
    const { isOwner } = await this.access.requireActive(viewerId, salonId);
    const where = and(
      eq(salonMembers.salonId, salonId),
      query.status ? eq(salonMembers.status, query.status) : undefined,
      query.role ? eq(staffRoles.name, query.role) : undefined,
      query.search ? contains(fullName, query.search) : undefined,
    );
    const [[counted], items] = await Promise.all([
      this.db
        .select({ total: count() })
        .from(salonMembers)
        .innerJoin(staffRoles, eq(staffRoles.id, salonMembers.staffRoleId))
        .innerJoin(userProfiles, eq(userProfiles.userId, salonMembers.hairdresserId))
        .where(where),
      this.members(salonId, where, isOwner ? 'everyone' : viewerId, query),
    ]);
    return makePage(items, counted?.total ?? 0, query);
  }

  // Members may open their own page before they are approved and while they are suspended.
  async one(viewerId: string, salonId: string, hairdresserId: string): Promise<TeamMemberDto> {
    const { isOwner } =
      viewerId === hairdresserId
        ? await this.access.of(viewerId, salonId)
        : await this.access.requireActive(viewerId, salonId);
    const where = and(
      eq(salonMembers.salonId, salonId),
      eq(salonMembers.hairdresserId, hairdresserId),
    );
    const [member] = await this.members(salonId, where, isOwner ? 'everyone' : viewerId);
    if (!member) throw new AppError('common.not_found');
    return member;
  }

  // `detailsOf`: whose contact details and figures are shown.
  private async members(
    salonId: string,
    where: SQL | undefined,
    detailsOf: string,
    page = { offset: 0, limit: 1 },
  ): Promise<TeamMemberDto[]> {
    const rows = await this.db
      .select({
        hairdresserId: salonMembers.hairdresserId,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
        email: users.email,
        phone: userProfiles.phone,
        avatarKey: files.storageKey,
        role: sql<StaffRole>`${staffRoles.name}`,
        status: salonMembers.status,
        joinedAt: salonMembers.joinedAt,
        average: hairdresserRating.average,
        count: hairdresserRating.count,
      })
      .from(salonMembers)
      .innerJoin(hairdressers, eq(hairdressers.userId, salonMembers.hairdresserId))
      .innerJoin(staffRoles, eq(staffRoles.id, salonMembers.staffRoleId))
      .innerJoin(users, eq(users.id, salonMembers.hairdresserId))
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
      .where(where)
      .orderBy(asc(userProfiles.firstName), asc(users.id))
      .limit(page.limit)
      .offset(page.offset);
    const ids = rows.map((row) => row.hairdresserId);
    const [bookings, services] = await Promise.all([
      this.bookingsOf(salonId, ids),
      this.servicesOf(salonId, ids),
    ]);
    return rows.map(({ email, phone, avatarKey, average, count: reviews, ...row }) => {
      const isShown = detailsOf === 'everyone' || detailsOf === row.hairdresserId;
      const isTheirs = (other: { hairdresserId: string }) =>
        other.hairdresserId === row.hairdresserId;
      const { hairdresserId: _, ...figures } = bookings.find(isTheirs) ?? {
        hairdresserId: '',
        completed: 0,
        noShow: 0,
        upcoming: 0,
      };
      return {
        ...row,
        joinedAt: row.joinedAt.toISOString(),
        avatarUrl: avatarKey && this.fileUrls.publicUrl(avatarKey),
        rating: { average, count: reviews },
        specialties: services.filter(isTheirs).map((service) => service.name),
        contact: isShown ? { email, phone } : null,
        reservations: isShown ? figures : null,
      };
    });
  }

  private bookingsOf(salonId: string, hairdresserIds: string[]) {
    const isUpcoming = and(
      gt(reservations.startsAt, this.clock.now()),
      inArray(reservations.status, ['pending', 'accepted', 'rescheduling']),
    );
    const total = (when: SQL | undefined) => sql<number>`(count(*) FILTER (WHERE ${when}))::int`;
    return this.db
      .select({
        hairdresserId: reservations.hairdresserId,
        completed: total(eq(reservations.status, 'completed')),
        noShow: total(eq(reservations.status, 'no_show')),
        upcoming: total(isUpcoming),
      })
      .from(reservations)
      .where(
        and(eq(reservations.salonId, salonId), inArray(reservations.hairdresserId, hairdresserIds)),
      )
      .groupBy(reservations.hairdresserId);
  }

  private servicesOf(salonId: string, hairdresserIds: string[]) {
    return this.db
      .select({ hairdresserId: salonServiceHairdressers.hairdresserId, name: hairstyles.name })
      .from(salonServiceHairdressers)
      .innerJoin(salonServices, eq(salonServices.id, salonServiceHairdressers.serviceId))
      .innerJoin(hairstyles, eq(hairstyles.id, salonServices.hairstyleId))
      .where(
        and(
          eq(salonServices.salonId, salonId),
          inArray(salonServiceHairdressers.hairdresserId, hairdresserIds),
        ),
      )
      .orderBy(asc(hairstyles.name), asc(hairstyles.id));
  }
}
