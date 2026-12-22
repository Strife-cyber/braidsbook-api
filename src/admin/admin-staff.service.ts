import { Inject, Injectable } from '@nestjs/common';
import { asc, count, eq } from 'drizzle-orm';
import type { CurrentUserData } from '../auth/auth.decorators.js';
import type { AdminLevel, AppRole } from '../auth/roles.js';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { makePage } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import { administrators, roles, userProfiles, users } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { PlaceService } from '../geography/place.service.js';
import { EmailVerificationService } from '../identity/email-verification.service.js';
import type {
  Administrator,
  AdministratorPageDto,
  CreateStaffDto,
  ListAdministratorsDto,
} from './admin-staff.contracts.js';
import { AuditService } from './audit.service.js';
import { createStaffAccount } from './staff-account.js';

// Who may administer. Only super administrators come here.
@Injectable()
export class AdminStaffService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly places: PlaceService,
    private readonly mails: EmailVerificationService,
    private readonly audit: AuditService,
  ) {}

  // Oldest first.
  async list(query: ListAdministratorsDto): Promise<AdministratorPageDto> {
    const [rows, [counted]] = await Promise.all([
      this.rows()
        .orderBy(asc(administrators.grantedAt), asc(administrators.userId))
        .offset(query.offset)
        .limit(query.limit),
      this.db.select({ total: count() }).from(administrators),
    ]);
    const items = rows.map((row) => this.present(row));
    return makePage(items, counted?.total ?? 0, query);
  }

  // A new account for somebody who is not in the app. They choose their password by email.
  async create(
    actor: CurrentUserData,
    { level, ...account }: CreateStaffDto,
  ): Promise<Administrator> {
    const userId = await this.db.transaction(async (tx) => {
      await this.requireStillSuper(tx, actor);
      await this.places.requireCountry(tx, account.countryCode);
      const grant = { level, grantedBy: actor.userId, at: this.clock.now() };
      const id = await createStaffAccount(tx, account, grant);
      await this.record(tx, actor, id, 'granted', { level });
      return id;
    });
    await this.mails.sendPasswordResetCode(userId);
    return this.one(userId);
  }

  // Gives an existing account access, or changes its level.
  async grant(actor: CurrentUserData, userId: string, level: AdminLevel): Promise<Administrator> {
    this.requireSomeoneElse(actor, userId);
    await this.db.transaction(async (tx) => {
      await this.requireStillSuper(tx, actor);
      const [user] = await tx
        .select({ status: users.status })
        .from(users)
        .where(eq(users.id, userId))
        .for('update');
      if (!user || user.status === 'deleted') throw new AppError('common.not_found');
      const current = await this.levelOf(tx, userId);
      if (current === level) return;
      const values = { userId, level, grantedBy: actor.userId, grantedAt: this.clock.now() };
      await tx
        .insert(administrators)
        .values(values)
        .onConflictDoUpdate({ target: administrators.userId, set: values });
      const what = current ? 'level_changed' : 'granted';
      await this.record(tx, actor, userId, what, { level, from: current });
    });
    return this.one(userId);
  }

  // A token already given keeps the access for up to 15 minutes.
  async revoke(actor: CurrentUserData, userId: string): Promise<void> {
    this.requireSomeoneElse(actor, userId);
    await this.db.transaction(async (tx) => {
      await this.requireStillSuper(tx, actor);
      const current = await this.levelOf(tx, userId);
      if (!current) throw new AppError('common.not_found');
      await tx.delete(administrators).where(eq(administrators.userId, userId));
      await this.record(tx, actor, userId, 'revoked', { from: current });
    });
  }

  // Nobody changes their own access, so there is always a super administrator left.
  private requireSomeoneElse(actor: CurrentUserData, userId: string): void {
    if (actor.userId === userId) throw new AppError('auth.forbidden');
  }

  // The token may be older than a revocation. The lock makes two changes take turns.
  private async requireStillSuper(tx: Tx, actor: CurrentUserData): Promise<void> {
    const supers = await tx
      .select({ userId: administrators.userId })
      .from(administrators)
      .where(eq(administrators.level, 'super_admin'))
      .for('update');
    if (!supers.some((row) => row.userId === actor.userId)) throw new AppError('auth.forbidden');
  }

  private async levelOf(tx: Tx, userId: string): Promise<AdminLevel | null> {
    const [row] = await tx
      .select({ level: administrators.level })
      .from(administrators)
      .where(eq(administrators.userId, userId));
    return row?.level ?? null;
  }

  private record(tx: Tx, actor: CurrentUserData, userId: string, what: string, details: object) {
    return this.audit.record(tx, {
      actorId: actor.userId,
      action: `admin.${what}`,
      entityType: 'user',
      entityId: userId,
      details,
    });
  }

  private async one(userId: string): Promise<Administrator> {
    const [row] = await this.rows().where(eq(administrators.userId, userId));
    if (!row) throw new AppError('common.not_found');
    return this.present(row);
  }

  private rows() {
    return this.db
      .select({
        id: users.id,
        email: users.email,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
        role: roles.name,
        level: administrators.level,
        grantedAt: administrators.grantedAt,
      })
      .from(administrators)
      .innerJoin(users, eq(users.id, administrators.userId))
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .leftJoin(roles, eq(roles.id, users.roleId));
  }

  private present(row: Awaited<ReturnType<AdminStaffService['rows']>>[number]): Administrator {
    const role = row.role as AppRole | null;
    return { ...row, role, grantedAt: row.grantedAt.toISOString() };
  }
}
