import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import type { Db } from '../db/db.module.js';
import { administrators, auditLog, users } from '../db/schema/index.js';
import { createStaffAccount, type StaffAccount } from './staff-account.js';

/** For the server's command line: makes the account with this email a super administrator. */
export function makeSuperAdmin(db: Db, account: StaffAccount, at: Date) {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, account.email));
    const grant = { level: 'super_admin' as const, grantedBy: null, at };
    let userId = existing?.id;
    if (userId) {
      await tx
        .insert(administrators)
        .values({ userId, level: grant.level, grantedAt: at })
        .onConflictDoUpdate({ target: administrators.userId, set: { level: grant.level } });
    } else {
      userId = await createStaffAccount(tx, account, grant);
    }
    await tx.insert(auditLog).values({
      id: uuidv7(),
      action: 'admin.granted',
      entityType: 'user',
      entityId: userId,
      details: { level: grant.level, from: 'command line' },
      createdAt: at,
    });
    return { userId, created: !existing };
  });
}
