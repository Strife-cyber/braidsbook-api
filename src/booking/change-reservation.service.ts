import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import type { CurrentUserData } from '../auth/auth.decorators.js';
import { ScheduleService } from '../availability/schedule.service.js';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { EXCLUSION_VIOLATION, isDbError } from '../db/errors.js';
import {
  notifications,
  rescheduleProposals,
  reservationCancellations,
  reservations,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { JobService } from '../jobs/jobs.service.js';
import { DiscountService } from '../marketing/discount.service.js';
import { OfferService } from '../professionals/offer.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { ProposeTimeDto, Reservation } from './reservation.contracts.js';
import { visibleTo } from './reservation-access.js';
import { type ChangeName, changeRule } from './reservation-changes.js';
import { autoCompleteHours, completeReservation, expireReservation } from './reservation-jobs.js';
import { ReservationReader } from './reservation-reader.service.js';

type ReservationRow = typeof reservations.$inferSelect;

@Injectable()
export class ChangeReservationService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly reader: ReservationReader,
    private readonly discounts: DiscountService,
    private readonly offers: OfferService,
    private readonly schedules: ScheduleService,
    private readonly jobs: JobService,
    private readonly settings: SettingsService,
  ) {}

  change(
    user: CurrentUserData,
    id: string,
    name: 'accept' | 'refuse' | 'complete' | 'noShow',
  ): Promise<Reservation> {
    return this.run(user, id, name);
  }

  cancel(user: CurrentUserData, id: string, reason: string): Promise<Reservation> {
    return this.run(user, id, 'cancel', async (tx) => {
      await tx.insert(reservationCancellations).values({
        reservationId: id,
        cancelledBy: user.userId,
        reason,
        cancelledAt: this.clock.now(),
      });
      return {};
    });
  }

  propose(user: CurrentUserData, id: string, input: ProposeTimeDto): Promise<Reservation> {
    const proposedStartsAt = new Date(input.startsAt);
    return this.run(user, id, 'propose', async (tx, reservation) => {
      await this.requireFree(tx, reservation, proposedStartsAt);
      await tx
        .insert(rescheduleProposals)
        .values({ reservationId: id, proposedStartsAt, reason: input.reason });
      await this.jobs.schedule(tx, expireReservation, { reservationId: id }, proposedStartsAt);
      return {};
    });
  }

  // The hairdresser's own proposal, so working hours are not checked again; other bookings are.
  acceptProposal(user: CurrentUserData, id: string): Promise<Reservation> {
    return this.run(user, id, 'acceptProposal', async (_tx, _reservation, proposedStartsAt) => {
      if (!proposedStartsAt) throw new AppError('reservation.status_conflict');
      if (proposedStartsAt <= this.clock.now()) throw new AppError('reservation.already_started');
      return { startsAt: proposedStartsAt };
    });
  }

  refuseProposal(user: CurrentUserData, id: string): Promise<Reservation> {
    return this.run(user, id, 'refuseProposal');
  }

  // Everything a change does is saved together. `extra` adds rows or columns of its own.
  private async run(
    user: CurrentUserData,
    id: string,
    name: ChangeName,
    extra?: (
      tx: Tx,
      reservation: ReservationRow,
      proposedStartsAt: Date | undefined,
    ) => Promise<{ startsAt?: Date }>,
  ): Promise<Reservation> {
    await this.db
      .transaction(async (tx) => {
        const reservation = await this.lock(tx, user, id);
        this.requireAllowed(user, reservation, name);
        const [proposal] = await tx
          .delete(rescheduleProposals)
          .where(eq(rescheduleProposals.reservationId, id))
          .returning({ startsAt: rescheduleProposals.proposedStartsAt });
        const more = await extra?.(tx, reservation, proposal?.startsAt);
        const { to } = changeRule(name);
        await tx
          .update(reservations)
          .set({ status: to, ...more })
          .where(eq(reservations.id, id));
        if (to === 'refused' || to === 'cancelled') await this.discounts.giveBack(tx, id);
        if (to === 'accepted') {
          await this.planCompletion(tx, id, more?.startsAt ?? reservation.startsAt);
        }
        await this.notify(tx, user, reservation, name);
      })
      .catch((error: unknown) => {
        if (isDbError(error, EXCLUSION_VIOLATION)) throw new AppError('reservation.overlap');
        throw error;
      });
    return this.reader.one(id);
  }

  private async planCompletion(tx: Tx, reservationId: string, startsAt: Date): Promise<void> {
    const hours = await this.settings.get(autoCompleteHours, tx);
    const at = new Date(startsAt.getTime() + hours * 3_600_000);
    await this.jobs.schedule(tx, completeReservation, { reservationId }, at);
  }

  // Two people changing the same reservation go one after the other; the second sees the new status.
  private async lock(tx: Tx, user: CurrentUserData, id: string): Promise<ReservationRow> {
    const [reservation] = await tx
      .select()
      .from(reservations)
      .where(and(eq(reservations.id, id), visibleTo(this.db, user)))
      .for('update');
    if (!reservation) throw new AppError('common.not_found');
    return reservation;
  }

  private requireAllowed(user: CurrentUserData, reservation: ReservationRow, name: ChangeName) {
    const rule = changeRule(name);
    const side = user.role === 'client' ? 'client' : 'professional';
    if (!rule.by.includes(side)) throw new AppError('auth.forbidden');
    if (!rule.from.includes(reservation.status)) throw new AppError('reservation.status_conflict');
    const hasStarted = reservation.startsAt <= this.clock.now();
    if (rule.when === 'before' && hasStarted) throw new AppError('reservation.already_started');
    if (rule.when === 'after' && !hasStarted) throw new AppError('reservation.not_started');
  }

  private async requireFree(tx: Tx, reservation: ReservationRow, startsAt: Date): Promise<void> {
    const offers = await this.offers.find({
      hairdresserId: reservation.hairdresserId,
      hairstyleId: reservation.hairstyleId,
    });
    const agreed = offers.map((offer) => ({
      ...offer,
      durationMinutes: reservation.durationMinutes,
    }));
    const [check] = await this.schedules.check(tx, agreed, startsAt, reservation.id);
    if (check?.state === 'busy') throw new AppError('reservation.overlap');
    // A booking that only moves does not count against the monthly limit.
    if (check?.state !== 'free' && check?.state !== 'full') {
      throw new AppError('reservation.time_unavailable');
    }
  }

  // Tells the client and the hairdresser, except the one who did it.
  private async notify(
    tx: Tx,
    user: CurrentUserData,
    reservation: ReservationRow,
    name: ChangeName,
  ): Promise<void> {
    const kind = changeRule(name).tells;
    if (!kind) return;
    // The end of a service only matters to the client, who is asked for a review.
    const people =
      kind === 'service_ended'
        ? [reservation.clientId]
        : [reservation.clientId, reservation.hairdresserId].filter((id) => id !== user.userId);
    await tx.insert(notifications).values(
      people.map((userId) => ({
        id: uuidv7(),
        userId,
        kind,
        reservationId: reservation.id,
        createdAt: this.clock.now(),
      })),
    );
  }
}
