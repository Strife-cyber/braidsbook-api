import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, isNull, max, ne, or, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { Clock } from '../common/clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import {
  auditLog,
  reservationCancellations,
  reservations,
  userProfiles,
  users,
} from '../db/schema/index.js';
import { Mailer } from '../mail/mailer.js';
import { unansweredSuspensionEmail } from '../mail/templates.js';
import { SettingsService } from '../settings/settings.service.js';
import { unansweredPenalty } from './reservation-jobs.js';

const ACTION = 'user.suspended_unanswered';

// Suspends a hairdresser whose last requests all went unanswered.
@Injectable()
export class PenaltyService {
  private readonly logger = new Logger(PenaltyService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly settings: SettingsService,
    private readonly mailer: Mailer,
  ) {}

  async afterMissedAnswer(hairdresserId: string): Promise<void> {
    const rule = await this.settings.get(unansweredPenalty);
    if (!rule.enabled) return;
    if (!(await this.missedLast(hairdresserId, rule.threshold))) return;
    const now = this.clock.now();
    const until = new Date(now.getTime() + rule.suspensionDays * 86_400_000);
    const suspended = await this.db.transaction(async (tx) => {
      const [user] = await tx
        .update(users)
        .set({ status: 'suspended', suspendedUntil: until })
        .where(and(eq(users.id, hairdresserId), eq(users.status, 'active')))
        .returning({ email: users.email });
      if (!user) return undefined;
      await tx.insert(auditLog).values({
        id: uuidv7(),
        action: ACTION,
        entityType: 'user',
        entityId: hairdresserId,
        details: { threshold: rule.threshold, until: until.toISOString() },
        createdAt: now,
      });
      return user;
    });
    if (suspended) await this.tell(hairdresserId, suspended.email, rule.suspensionDays);
  }

  // Looks at the latest requests in the order they came, since the last suspension. A request
  // still waiting, or withdrawn by the client, says nothing about the hairdresser.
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
      .where(
        and(
          eq(reservations.hairdresserId, hairdresserId),
          ne(reservations.status, 'pending'),
          or(
            isNull(reservationCancellations.cancelledBy),
            ne(reservationCancellations.cancelledBy, reservations.clientId),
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

  private async tell(userId: string, email: string, days: number): Promise<void> {
    const [profile] = await this.db
      .select({ firstName: userProfiles.firstName, language: userProfiles.language })
      .from(userProfiles)
      .where(eq(userProfiles.userId, userId));
    if (!profile) return;
    const content = unansweredSuspensionEmail(profile.language, profile.firstName, days);
    await this.mailer.send({ to: email, ...content }).catch((error: unknown) => {
      this.logger.error(`Could not send the suspension mail for user ${userId}`, error);
    });
  }
}
