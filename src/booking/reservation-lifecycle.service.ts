import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, gt } from 'drizzle-orm';
import { Clock } from '../common/clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import {
  notifications,
  rescheduleProposals,
  reservationCancellations,
  reservations,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { JobService } from '../jobs/jobs.service.js';
import { DiscountService } from '../marketing/discount.service.js';
import { LoyaltyPoints } from '../marketing/loyalty-points.service.js';
import { NotificationService } from '../notifications/notification.service.js';
import { PenaltyService } from './penalty.service.js';
import { completeReservation, expireReservation, remindAppointment } from './reservation-jobs.js';
import type { ReservationRow } from './reservation-writer.service.js';

const HOUR_MS = 3_600_000;

// What happens to a reservation when nobody acts.
@Injectable()
export class ReservationLifecycle implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly jobs: JobService,
    private readonly discounts: DiscountService,
    private readonly penalties: PenaltyService,
    private readonly notifications: NotificationService,
    private readonly points: LoyaltyPoints,
  ) {}

  onModuleInit(): void {
    this.jobs.handle(expireReservation, ({ reservationId }) => this.expire(reservationId));
    this.jobs.handle(completeReservation, ({ reservationId }) => this.complete(reservationId));
    this.jobs.handle(remindAppointment, (job) => this.remind(job.reservationId, job.startsAt));
  }

  // A request nobody answered is cancelled by the system, which is how the penalty rule finds it.
  // A new time the client never answered counts as refused: the hairdresser did their part.
  private async expire(reservationId: string): Promise<void> {
    const missedBy = await this.db.transaction(async (tx) => {
      const reservation = await this.lock(tx, reservationId);
      const now = this.clock.now();
      if (reservation?.status === 'rescheduling') {
        await this.expireProposal(tx, reservation, now);
        return undefined;
      }
      if (reservation?.status !== 'pending' || reservation.startsAt > now) return undefined;
      await this.close(tx, reservation, 'cancelled');
      await tx.insert(reservationCancellations).values({ reservationId, cancelledAt: now });
      await this.notifications.tell(
        tx,
        [reservation.clientId],
        'appointment_cancelled',
        reservation.id,
      );
      return reservation.hairdresserId;
    });
    if (missedBy) await this.penalties.afterMissedAnswer(missedBy);
  }

  private async expireProposal(tx: Tx, reservation: ReservationRow, now: Date): Promise<void> {
    const [proposal] = await tx
      .select({ startsAt: rescheduleProposals.proposedStartsAt })
      .from(rescheduleProposals)
      .where(eq(rescheduleProposals.reservationId, reservation.id));
    if (proposal && proposal.startsAt > now) return;
    await tx
      .delete(rescheduleProposals)
      .where(eq(rescheduleProposals.reservationId, reservation.id));
    await this.close(tx, reservation, 'refused');
    const people = [reservation.clientId, reservation.hairdresserId];
    await this.notifications.tell(tx, people, 'appointment_refused', reservation.id);
  }

  private async complete(reservationId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const reservation = await this.lock(tx, reservationId);
      if (reservation?.status !== 'accepted' || reservation.startsAt > this.clock.now()) return;
      await this.setStatus(tx, reservationId, 'completed');
      await this.points.afterCompletion(tx, reservation);
      await this.notifications.tell(tx, [reservation.clientId], 'service_ended', reservation.id);
    });
  }

  private async remind(reservationId: string, startsAt: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const reservation = await this.lock(tx, reservationId);
      const now = this.clock.now();
      if (reservation?.status !== 'accepted' || reservation.startsAt <= now) return;
      if (reservation.startsAt.toISOString() !== new Date(startsAt).toISOString()) return;
      // The job may run twice.
      const [reminded] = await tx
        .select({ id: notifications.id })
        .from(notifications)
        .where(
          and(
            eq(notifications.reservationId, reservationId),
            eq(notifications.kind, 'appointment_reminder'),
            gt(notifications.createdAt, new Date(now.getTime() - HOUR_MS)),
          ),
        )
        .limit(1);
      if (reminded) return;
      const people = [reservation.clientId, reservation.hairdresserId];
      await this.notifications.tell(tx, people, 'appointment_reminder', reservationId);
    });
  }

  private async lock(tx: Tx, id: string): Promise<ReservationRow | undefined> {
    const [row] = await tx.select().from(reservations).where(eq(reservations.id, id)).for('update');
    return row;
  }

  private async close(tx: Tx, reservation: ReservationRow, status: 'cancelled' | 'refused') {
    await this.setStatus(tx, reservation.id, status);
    await this.discounts.giveBack(tx, reservation.id);
  }

  private async setStatus(tx: Tx, id: string, status: ReservationRow['status']): Promise<void> {
    await tx.update(reservations).set({ status }).where(eq(reservations.id, id));
  }
}
