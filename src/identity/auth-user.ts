import { eq, type SQL } from 'drizzle-orm';
import { ROLE_NAMES, type RoleName } from '../auth/roles.js';
import { AppError } from '../common/errors/app-error.js';
import type { Db } from '../db/db.module.js';
import { roles, userProfiles, users } from '../db/schema/index.js';
import type { RegistrationResponse } from './registration.contracts.js';

type UserRow = typeof users.$inferSelect;
type ProfileRow = typeof userProfiles.$inferSelect;
export type AuthUser = { user: UserRow; profile: ProfileRow; role: RoleName };

export async function findAuthUser(db: Db, condition: SQL): Promise<AuthUser | undefined> {
  const [row] = await db
    .select({ user: users, profile: userProfiles, roleName: roles.name })
    .from(users)
    .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(condition);
  if (!row) return undefined;
  const role = ROLE_NAMES.find((name) => name === row.roleName);
  if (!role) throw new Error(`Unknown role ${row.roleName}`);
  return { user: row.user, profile: row.profile, role };
}

export function assertCanSignIn({ user }: AuthUser, now: Date): void {
  if (user.status === 'deleted') throw new AppError('auth.invalid_credentials');
  if (user.status === 'blocked') throw new AppError('auth.account_blocked');
  if (user.status === 'suspended' && (!user.suspendedUntil || user.suspendedUntil > now)) {
    throw new AppError('auth.account_suspended');
  }
}

export function toUserSummary({ user, profile, role }: AuthUser): RegistrationResponse['user'] {
  return {
    id: user.id,
    email: user.email,
    firstName: profile.firstName,
    lastName: profile.lastName,
    phone: profile.phone,
    countryCode: profile.countryCode,
    language: profile.language,
    role,
    emailVerified: user.emailVerified,
  };
}

export function toAuthResponse(
  found: AuthUser,
  session: { accessToken: string; refreshToken: string; expiresIn: number },
): RegistrationResponse {
  return { user: toUserSummary(found), ...session };
}
