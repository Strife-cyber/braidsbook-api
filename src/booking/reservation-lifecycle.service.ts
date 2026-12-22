import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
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
import { PenaltyService } from './penalty.service.js';
import { completeReservation, expireReservation } from './reservation-jobs.js';

type ReservationRow = typeof reservations.$inferSelect;

// What happens to a reservation when nobody acts.
@Injectable()
export class ReservationLifecycle implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly jobs: JobService,
    private readonly discounts: DiscountService,
    private readonly penalties: PenaltyService,
  ) {}

  onModuleInit(): void {
    this.jobs.handle(expireReservation, ({ reservationId }) => this.expire(reservationId));
    this.jobs.handle(completeReservation, ({ reservationId }) => this.complete(reservationId));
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
      await this.tell(tx, reservation, [reservation.clientId], 'appointment_cancelled');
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
    await this.tell(tx, reservation, people, 'appointment_refused');
  }

  private async complete(reservationId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const reservation = await this.lock(tx, reservationId);
      if (reservation?.status !== 'accepted' || reservation.startsAt > this.clock.now()) return;
      await this.setStatus(tx, reservationId, 'completed');
      await this.tell(tx, reservation, [reservation.clientId], 'service_ended');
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

  private async tell(
    tx: Tx,
    reservation: ReservationRow,
    people: string[],
    kind: typeof notifications.$inferInsert.kind,
  ): Promise<void> {
    const createdAt = this.clock.now();
    await tx.insert(notifications).values(
      people.map((userId) => ({
        id: uuidv7(),
        userId,
        kind,
        reservationId: reservation.id,
        createdAt,
      })),
    );
  }
}
