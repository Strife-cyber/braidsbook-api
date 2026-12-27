import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, max, ne, or, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { Clock } from '../common/clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import {
  auditLog,
  reservationCancellations,
  reservationSearches,
  reservations,
  users,
} from '../db/schema/index.js';
import { AccountNotices } from '../notifications/account-notice.service.js';
import { isActiveUser } from '../professionals/hairdresser.queries.js';
import { SettingsService } from '../settings/settings.service.js';
import { unansweredPenalty } from './reservation-jobs.js';

const ACTION = 'user.suspended_unanswered';

// Suspends a hairdresser whose last requests all went unanswered.
@Injectable()
export class PenaltyService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly settings: SettingsService,
    private readonly notices: AccountNotices,
  ) {}

  async afterMissedAnswer(hairdresserId: string): Promise<void> {
    const rule = await this.settings.get(unansweredPenalty);
    if (!rule.enabled) return;
    if (!(await this.missedLast(hairdresserId, rule.threshold))) return;
    const now = this.clock.now();
    const until = new Date(now.getTime() + rule.suspensionDays * 86_400_000);
    await this.db.transaction(async (tx) => {
      const [user] = await tx
        .update(users)
        .set({ status: 'suspended', suspendedUntil: until })
        .where(and(eq(users.id, hairdresserId), isActiveUser(now)))
        .returning({ id: users.id });
      if (!user) return;
      await tx.insert(auditLog).values({
        id: uuidv7(),
        action: ACTION,
        entityType: 'user',
        entityId: hairdresserId,
        details: { threshold: rule.threshold, until: until.toISOString() },
        createdAt: now,
      });
      const suspended = { kind: 'account_suspended', days: rule.suspensionDays } as const;
      await this.notices.plan(tx, hairdresserId, suspended);
      await this.notices.plan(tx, hairdresserId, { kind: 'account_reactivated' }, until);
    });
  }

  // Looks at the latest requests in the order they came, since the last suspension. A request
  // still waiting, withdrawn by the client, or given up when the client chose someone the search
  // found, says nothing about the hairdresser.
  private async missedLast(hairdresserId: string, threshold: number): Promise<boolean> {
    const [last] = await this.db
      .select({ at: max(auditLog.createdAt) })
      .from(auditLog)
      .where(and(eq(auditLog.action, ACTION), eq(auditLog.entityId, hairdresserId)));
    const rows = await this.db
      .select({
        missed: sql<boolean>`${reservations.status} = 'cancelled' AND ${reservationCancellations.cancelledBy} IS NULL`,
        cancelledAt: reservationCancellations.cancelledAt,
      })
      .from(reservations)
      .leftJoin(
        reservationCancellations,
        eq(reservationCancellations.reservationId, reservations.id),
      )
      .leftJoin(reservationSearches, eq(reservationSearches.reservationId, reservations.id))
      .where(
        and(
          eq(reservations.hairdresserId, hairdresserId),
          ne(reservations.status, 'pending'),
          or(
            isNull(reservationCancellations.cancelledBy),
            ne(reservationCancellations.cancelledBy, reservations.clientId),
          ),
          // A refusal is an answer, even when the client then chose someone the search found.
          or(
            ne(reservations.status, 'cancelled'),
            isNull(reservationSearches.outcome),
            ne(reservationSearches.outcome, 'client_chose'),
          ),
        ),
      )
      .orderBy(desc(reservations.createdAt), desc(reservations.id))
      .limit(threshold);
    const since = last?.at ?? new Date(0);
    return (
      rows.length === threshold &&
      rows.every((row) => row.missed && row.cancelledAt && row.cancelledAt > since)
    );
  }
}
