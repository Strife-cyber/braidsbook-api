import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, gt, isNull, not, or, type SQL, sql } from 'drizzle-orm';
import type { CurrentUserData } from '../auth/auth.decorators.js';
import { ADMIN_LEVELS, type AdminLevel, type AppRole, type RoleName } from '../auth/roles.js';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage } from '../common/pagination/pagination.js';
import { contains } from '../db/contains.js';
import { DB, type Db } from '../db/db.module.js';
import {
  administrators,
  files,
  loginSessions,
  roles,
  userProfiles,
  users,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { AccountDeletionService } from '../identity/account-deletion.service.js';
import { AccountNotices } from '../notifications/account-notice.service.js';
import type {
  AdminUser,
  AdminUserDetailDto,
  AdminUserPageDto,
  ListUsersDto,
  SuspendUserDto,
} from './admin-moderation.contracts.js';
import { AuditService } from './audit.service.js';

type Row = Awaited<ReturnType<AdminUserService['rows']>>[number];

@Injectable()
export class AdminUserService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly fileUrls: FileUrls,
    private readonly accounts: AccountDeletionService,
    private readonly notices: AccountNotices,
    private readonly audit: AuditService,
  ) {}

  // Newest first.
  async list(query: ListUsersDto): Promise<AdminUserPageDto> {
    const { search, role, status } = query;
    const fullName = sql`${userProfiles.firstName} || ' ' || ${userProfiles.lastName}`;
    const where = and(
      search
        ? or(
            contains(fullName, search),
            contains(users.email, search),
            contains(userProfiles.phone, search),
          )
        : undefined,
      role ? this.hasRole(role) : undefined,
      status ? this.hasStatus(status) : undefined,
    );
    const [rows, [counted]] = await Promise.all([
      this.rows()
        .where(where)
        .orderBy(desc(users.createdAt), desc(users.id))
        .offset(query.offset)
        .limit(query.limit),
      this.db
        .select({ total: count() })
        .from(users)
        .leftJoin(roles, eq(roles.id, users.roleId))
        .leftJoin(administrators, eq(administrators.userId, users.id))
        .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
        .where(where),
    ]);
    const items = rows.map((row) => this.present(row));
    return makePage(items, counted?.total ?? 0, query);
  }

  async one(userId: string): Promise<AdminUserDetailDto> {
    const [row] = await this.rows().where(eq(users.id, userId));
    if (!row) throw new AppError('common.not_found');
    const { canDelete: _, ...activity } = await this.accounts.check(userId);
    return { ...this.present(row), ...activity };
  }

  // Signed out everywhere; an access token already given still works for up to 15 minutes.
  async suspend(
    actor: CurrentUserData,
    userId: string,
    { days, reason }: SuspendUserDto,
  ): Promise<AdminUserDetailDto> {
    const until = days ? new Date(this.clock.now().getTime() + days * 86_400_000) : null;
    await this.db.transaction(async (tx) => {
      await this.lock(tx, actor, userId);
      await this.set(tx, userId, 'suspended', until);
      await this.record(tx, actor, userId, 'suspended', { reason, until });
      const notice = { name: '', reason, days: days ?? null };
      await this.notices.plan(tx, userId, { kind: 'moderation_account_suspended', ...notice });
      if (until) {
        await this.notices.plan(tx, userId, { kind: 'moderation_account_over', ...notice }, until);
      }
    });
    return this.one(userId);
  }

  async block(actor: CurrentUserData, userId: string, reason: string): Promise<AdminUserDetailDto> {
    await this.db.transaction(async (tx) => {
      const status = await this.lock(tx, actor, userId);
      if (status === 'blocked') return;
      await this.set(tx, userId, 'blocked', null);
      await this.record(tx, actor, userId, 'blocked', { reason });
      const notice = { name: '', reason, days: null };
      await this.notices.plan(tx, userId, { kind: 'moderation_account_blocked', ...notice });
    });
    return this.one(userId);
  }

  async reactivate(actor: CurrentUserData, userId: string): Promise<AdminUserDetailDto> {
    await this.db.transaction(async (tx) => {
      const status = await this.lock(tx, actor, userId);
      if (status === 'active') return;
      await tx
        .update(users)
        .set({ status: 'active', suspendedUntil: null })
        .where(eq(users.id, userId));
      await this.record(tx, actor, userId, 'reactivated', {});
      const notice = { name: '', reason: '', days: null };
      await this.notices.plan(tx, userId, { kind: 'moderation_account_restored', ...notice });
    });
    return this.one(userId);
  }

  // Nobody moderates themselves or a super administrator; only the latter moderate administrators.
  private async lock(tx: Tx, actor: CurrentUserData, userId: string) {
    const [target] = await tx
      .select({ status: users.status })
      .from(users)
      .where(eq(users.id, userId))
      .for('update', { of: users });
    if (!target || target.status === 'deleted') throw new AppError('common.not_found');
    const [grant] = await tx
      .select({ level: administrators.level })
      .from(administrators)
      .where(eq(administrators.userId, userId));
    const isProtected =
      grant?.level === 'super_admin' ||
      (grant?.level === 'admin' && actor.adminLevel !== 'super_admin');
    if (isProtected || actor.userId === userId) throw new AppError('auth.forbidden');
    return target.status;
  }

  private async set(tx: Tx, userId: string, status: 'suspended' | 'blocked', until: Date | null) {
    await tx.update(users).set({ status, suspendedUntil: until }).where(eq(users.id, userId));
    await tx.delete(loginSessions).where(eq(loginSessions.userId, userId));
  }

  private record(tx: Tx, actor: CurrentUserData, userId: string, what: string, details: object) {
    return this.audit.record(tx, {
      actorId: actor.userId,
      action: `user.${what}`,
      entityType: 'user',
      entityId: userId,
      details,
    });
  }

  private hasRole(role: RoleName): SQL {
    const level = ADMIN_LEVELS.find((name) => name === role);
    return level ? eq(administrators.level, level) : eq(roles.name, role);
  }

  private hasStatus(status: AdminUser['status']): SQL | undefined {
    const now = this.clock.now();
    const isRunning = or(isNull(users.suspendedUntil), gt(users.suspendedUntil, now)) as SQL;
    const isSuspended = eq(users.status, 'suspended');
    if (status === 'suspended') return and(isSuspended, isRunning);
    if (status === 'active') {
      return or(eq(users.status, 'active'), and(isSuspended, not(isRunning)));
    }
    return eq(users.status, status);
  }

  private rows() {
    return this.db
      .select({
        id: users.id,
        email: users.email,
        emailVerified: users.emailVerified,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
        phone: userProfiles.phone,
        avatarKey: files.storageKey,
        role: sql<AppRole | null>`${roles.name}`,
        adminLevel: sql<AdminLevel | null>`${administrators.level}`,
        status: users.status,
        suspendedUntil: users.suspendedUntil,
        countryCode: userProfiles.countryCode,
        language: userProfiles.language,
        createdAt: users.createdAt,
      })
      .from(users)
      .leftJoin(roles, eq(roles.id, users.roleId))
      .leftJoin(administrators, eq(administrators.userId, users.id))
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .leftJoin(files, eq(files.id, userProfiles.avatarFileId));
  }

  private present({ avatarKey, status, suspendedUntil, createdAt, ...row }: Row): AdminUser {
    const isOver =
      status === 'suspended' && suspendedUntil !== null && suspendedUntil <= this.clock.now();
    return {
      ...row,
      avatarUrl: avatarKey && this.fileUrls.publicUrl(avatarKey),
      status: isOver ? 'active' : status,
      suspendedUntil: isOver ? null : (suspendedUntil?.toISOString() ?? null),
      createdAt: createdAt.toISOString(),
    };
  }
}
