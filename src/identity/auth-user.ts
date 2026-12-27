import { eq, type SQL } from 'drizzle-orm';
import { type AdminLevel, APP_ROLES, type AppRole } from '../auth/roles.js';
import { AppError } from '../common/errors/app-error.js';
import type { Db } from '../db/db.module.js';
import { administrators, roles, userProfiles, users } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import type { RegistrationResponse } from './registration.contracts.js';

type UserRow = typeof users.$inferSelect;
type ProfileRow = typeof userProfiles.$inferSelect;
export type AuthUser = {
  user: UserRow;
  profile: ProfileRow;
  role: AppRole | null;
  adminLevel: AdminLevel | null;
};

export async function findAuthUser(db: Db | Tx, condition: SQL): Promise<AuthUser | undefined> {
  const [row] = await db
    .select({
      user: users,
      profile: userProfiles,
      roleName: roles.name,
      adminLevel: administrators.level,
    })
    .from(users)
    .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
    .leftJoin(roles, eq(roles.id, users.roleId))
    .leftJoin(administrators, eq(administrators.userId, users.id))
    .where(condition);
  if (!row) return undefined;
  const role = APP_ROLES.find((name) => name === row.roleName) ?? null;
  if (row.roleName && !role) throw new Error(`Unknown role ${row.roleName}`);
  return { user: row.user, profile: row.profile, role, adminLevel: row.adminLevel };
}

export function assertCanSignIn({ user }: AuthUser, now: Date): void {
  if (user.status === 'deleted') throw new AppError('auth.invalid_credentials');
  if (user.status === 'blocked') throw new AppError('auth.account_blocked');
  if (user.status === 'suspended' && (!user.suspendedUntil || user.suspendedUntil > now)) {
    throw new AppError('auth.account_suspended');
  }
}

export function canSignIn(found: AuthUser, now: Date): boolean {
  try {
    assertCanSignIn(found, now);
    return true;
  } catch {
    return false;
  }
}

export function toUserSummary({
  user,
  profile,
  role,
  adminLevel,
}: AuthUser): RegistrationResponse['user'] {
  return {
    id: user.id,
    email: user.email,
    firstName: profile.firstName,
    lastName: profile.lastName,
    phone: profile.phone,
    countryCode: profile.countryCode,
    language: profile.language,
    role,
    adminLevel,
    emailVerified: user.emailVerified,
  };
}

export function toAuthResponse(
  found: AuthUser,
  session: { accessToken: string; refreshToken: string; expiresIn: number },
): RegistrationResponse {
  return { user: toUserSummary(found), ...session };
}
