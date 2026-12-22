import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import type { AdminLevel } from '../auth/roles.js';
import { AppError } from '../common/errors/app-error.js';
import { administrators, userProfiles, users } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';

export type StaffAccount = {
  email: string;
  firstName: string;
  lastName: string;
  countryCode: string;
  language: 'fr' | 'en';
};

/** An account that only administers. It has no password until its owner sets one by email. */
export async function createStaffAccount(
  tx: Tx,
  input: StaffAccount,
  grant: { level: AdminLevel; grantedBy: string | null; at: Date },
): Promise<string> {
  const [sameEmail] = await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, input.email));
  if (sameEmail) throw new AppError('auth.email_taken');

  const userId = uuidv7();
  const { email, ...person } = input;
  await tx.insert(users).values({ id: userId, email, createdAt: grant.at });
  await tx.insert(userProfiles).values({ ...person, userId, phone: '' });
  await tx.insert(administrators).values({
    userId,
    level: grant.level,
    grantedBy: grant.grantedBy,
    grantedAt: grant.at,
  });
  return userId;
}
