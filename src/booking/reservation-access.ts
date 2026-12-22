import { and, eq, inArray, type SQL } from 'drizzle-orm';
import type { CurrentUserData } from '../auth/auth.decorators.js';
import { AppError } from '../common/errors/app-error.js';
import type { Db } from '../db/db.module.js';
import { reservations, salons } from '../db/schema/index.js';

// The bookings a person takes part in: their own, those they serve, or those of their salon.
export function visibleTo(db: Db, user: CurrentUserData): SQL {
  switch (user.role) {
    case 'client':
      return eq(reservations.clientId, user.userId);
    case 'hairdresser':
      return eq(reservations.hairdresserId, user.userId);
    case 'salon_owner':
      return inArray(
        reservations.salonId,
        db.select({ id: salons.id }).from(salons).where(eq(salons.ownerId, user.userId)),
      );
    default:
      throw new AppError('auth.forbidden');
  }
}

export async function requireOwnSalon(db: Db, ownerId: string, salonId: string): Promise<void> {
  const [salon] = await db
    .select({ id: salons.id })
    .from(salons)
    .where(and(eq(salons.id, salonId), eq(salons.ownerId, ownerId)));
  if (!salon) throw new AppError('common.not_found');
}
