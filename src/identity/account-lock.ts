import { and, asc, eq, inArray, ne, or } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error.js';
import { hairdressers, products, salonMembers, salons, users } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';

// Deleting an account and tying it to a new booking or order take turns. Everyone locks in the same
// order, or two of them could wait for each other: products, hairdressers, then users.

// None of these accounts is deleted before this transaction ends. The access token of a deleted
// account still works for some minutes, so the caller is checked too.
export async function keepAccounts(tx: Tx, callerId: string, others: string[]): Promise<void> {
  const rows = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(inArray(users.id, [callerId, ...others]), ne(users.status, 'deleted')))
    .orderBy(asc(users.id))
    .for('key share');
  const live = new Set(rows.map(({ id }) => id));
  if (!live.has(callerId)) throw new AppError('auth.unauthenticated');
  if (others.some((id) => !live.has(id))) throw new AppError('common.not_found');
}

// Waits for the bookings and orders being saved with this account, and holds back new ones.
export async function lockForDeletion(tx: Tx, userId: string): Promise<void> {
  await tx
    .select({ id: products.id })
    .from(products)
    .where(eq(products.sellerId, userId))
    .orderBy(asc(products.id))
    .for('update');
  // The team of an owner too: nobody books them at the salon while it closes.
  const team = tx
    .select({ id: salonMembers.hairdresserId })
    .from(salonMembers)
    .innerJoin(salons, eq(salons.id, salonMembers.salonId))
    .where(eq(salons.ownerId, userId));
  await tx
    .select({ id: hairdressers.userId })
    .from(hairdressers)
    .where(or(eq(hairdressers.userId, userId), inArray(hairdressers.userId, team)))
    .orderBy(asc(hairdressers.userId))
    .for('update');
  const [user] = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, userId), ne(users.status, 'deleted')))
    .for('update');
  if (!user) throw new AppError('auth.unauthenticated');
}
