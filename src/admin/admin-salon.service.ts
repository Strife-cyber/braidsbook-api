import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import { alias, QueryBuilder } from 'drizzle-orm/pg-core';
import { AppError } from '../common/errors/app-error.js';
import { makePage } from '../common/pagination/pagination.js';
import { contains } from '../db/contains.js';
import { DB, type Db } from '../db/db.module.js';
import { places, salonMembers, salons, userProfiles } from '../db/schema/index.js';
import { AccountNotices } from '../notifications/account-notice.service.js';
import type {
  AdminSalonDto,
  AdminSalonPageDto,
  ListAdminSalonsDto,
  SalonStatusDto,
} from './admin-moderation.contracts.js';
import { AuditService } from './audit.service.js';

const member = alias(salonMembers, 'm');
const memberCount = sql<number>`${new QueryBuilder()
  .select({ value: sql`count(*)::int` })
  .from(member)
  .where(and(eq(member.salonId, salons.id), eq(member.status, 'active')))}`;
const KINDS = {
  active: 'moderation_salon_restored',
  suspended: 'moderation_salon_suspended',
  closed: 'moderation_salon_closed',
} as const;

@Injectable()
export class AdminSalonService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly notices: AccountNotices,
    private readonly audit: AuditService,
  ) {}

  // Newest first.
  async list(query: ListAdminSalonsDto): Promise<AdminSalonPageDto> {
    const where = and(
      query.search ? contains(salons.name, query.search) : undefined,
      query.status ? eq(salons.status, query.status) : undefined,
    );
    const [rows, [counted]] = await Promise.all([
      this.rows()
        .where(where)
        .orderBy(desc(salons.createdAt), desc(salons.id))
        .offset(query.offset)
        .limit(query.limit),
      this.db.select({ total: count() }).from(salons).where(where),
    ]);
    const items = rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
    return makePage(items, counted?.total ?? 0, query);
  }

  // Clients no longer see a salon that is suspended or closed. Bookings already made stay.
  async setStatus(
    actorId: string,
    salonId: string,
    { status, reason }: SalonStatusDto,
  ): Promise<AdminSalonDto> {
    await this.db.transaction(async (tx) => {
      const [salon] = await tx
        .select({ name: salons.name, ownerId: salons.ownerId, status: salons.status })
        .from(salons)
        .where(eq(salons.id, salonId))
        .for('update');
      if (!salon) throw new AppError('common.not_found');
      if (salon.status === status) return;
      await tx.update(salons).set({ status }).where(eq(salons.id, salonId));
      await this.audit.record(tx, {
        actorId,
        action: 'salon.status_changed',
        entityType: 'salon',
        entityId: salonId,
        details: { from: salon.status, to: status, reason },
      });
      const notice = { kind: KINDS[status], name: salon.name, reason, days: null };
      await this.notices.plan(tx, salon.ownerId, notice);
    });
    const [row] = await this.rows().where(eq(salons.id, salonId));
    if (!row) throw new AppError('common.not_found');
    return { ...row, createdAt: row.createdAt.toISOString() };
  }

  private rows() {
    return this.db
      .select({
        id: salons.id,
        name: salons.name,
        status: salons.status,
        email: salons.email,
        phone: salons.phone,
        address: places.label,
        countryCode: places.countryCode,
        owner: {
          id: userProfiles.userId,
          firstName: userProfiles.firstName,
          lastName: userProfiles.lastName,
        },
        members: memberCount,
        createdAt: salons.createdAt,
      })
      .from(salons)
      .innerJoin(places, eq(places.id, salons.placeId))
      .innerJoin(userProfiles, eq(userProfiles.userId, salons.ownerId));
  }
}
