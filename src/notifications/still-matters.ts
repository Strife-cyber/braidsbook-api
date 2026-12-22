import { and, eq, gt, isNull } from 'drizzle-orm';
import type { Db } from '../db/db.module.js';
import {
  type notifications,
  reservationSearches,
  reservations,
  searchOffers,
} from '../db/schema/index.js';
import type { NotificationKind } from './notification-text.js';

type Row = typeof notifications.$inferSelect;
type Status = (typeof reservations.$inferSelect)['status'];

const EXPECTED: Partial<Record<NotificationKind, Status>> = {
  appointment_requested: 'pending',
  reschedule_proposed: 'rescheduling',
  appointment_reminder: 'accepted',
};

// Asking for something already done, or no longer possible, would only confuse.
export async function stillMatters(db: Db, row: Row, now: Date): Promise<boolean> {
  const status = EXPECTED[row.kind];
  if (status) {
    const [found] = await db
      .select({ status: reservations.status })
      .from(reservations)
      .where(eq(reservations.id, row.reservationId));
    return found?.status === status;
  }
  if (row.kind !== 'offer_received' && row.kind !== 'offer_accepted') return true;
  const isMine = eq(searchOffers.hairdresserId, row.userId);
  const [offer] = await db
    .select({ id: searchOffers.reservationId })
    .from(searchOffers)
    .innerJoin(
      reservationSearches,
      eq(reservationSearches.reservationId, searchOffers.reservationId),
    )
    .where(
      and(
        eq(searchOffers.reservationId, row.reservationId),
        row.kind === 'offer_received'
          ? and(isMine, eq(searchOffers.status, 'waiting'))
          : eq(searchOffers.status, 'accepted'),
        isNull(reservationSearches.closedAt),
        gt(reservationSearches.searchUntil, now),
      ),
    )
    .limit(1);
  return offer !== undefined;
}
