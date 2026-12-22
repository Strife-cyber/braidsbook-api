import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { type memberStatus, salonMembers, salons, staffRoles } from '../db/schema/index.js';
import type { StaffRole } from './staff-roles.js';

export type SalonAccess = {
  isOwner: boolean;
  role: StaffRole | null;
  memberStatus: (typeof memberStatus.enumValues)[number] | null;
};

// What a person may do in a salon. Everyone else gets "forbidden"; an unknown salon, "not found".
@Injectable()
export class SalonAccessService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async of(userId: string, salonId: string): Promise<SalonAccess> {
    const [row] = await this.db
      .select({
        ownerId: salons.ownerId,
        role: sql<StaffRole | null>`${staffRoles.name}`,
        memberStatus: salonMembers.status,
      })
      .from(salons)
      .leftJoin(
        salonMembers,
        and(eq(salonMembers.salonId, salons.id), eq(salonMembers.hairdresserId, userId)),
      )
      .leftJoin(staffRoles, eq(staffRoles.id, salonMembers.staffRoleId))
      .where(eq(salons.id, salonId));
    if (!row) throw new AppError('common.not_found');
    const { ownerId, ...member } = row;
    return { isOwner: ownerId === userId, ...member };
  }

  async requireOwner(userId: string, salonId: string): Promise<void> {
    if (!(await this.of(userId, salonId)).isOwner) throw new AppError('auth.forbidden');
  }

  async requireActive(userId: string, salonId: string): Promise<SalonAccess> {
    const access = await this.of(userId, salonId);
    if (!access.isOwner && access.memberStatus !== 'active') throw new AppError('auth.forbidden');
    return access;
  }
}
