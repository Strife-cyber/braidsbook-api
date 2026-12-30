import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, inArray, ne } from 'drizzle-orm';
import type { CurrentUserData } from '../auth/auth.decorators.js';
import { ScheduleService } from '../availability/schedule.service.js';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { EXCLUSION_VIOLATION, isDbError } from '../db/errors.js';
import {
  hairdressers,
  rescheduleProposals,
  reservationCancellations,
  reservations,
  salonMembers,
  salons,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { JobService } from '../jobs/jobs.service.js';
import { DiscountService } from '../marketing/discount.service.js';
import { LoyaltyPoints } from '../marketing/loyalty-points.service.js';
import { NotificationService } from '../notifications/notification.service.js';
import { OfferService } from '../professionals/offer.service.js';
import type { ProposeTimeDto, Reservation } from './reservation.contracts.js';
import { visibleTo } from './reservation-access.js';
import { CHANGES, type ChangeName, changeRule } from './reservation-changes.js';
import { expireReservation } from './reservation-jobs.js';
import { ReservationReader } from './reservation-reader.service.js';
import { type ReservationRow, ReservationWriter } from './reservation-writer.service.js';
import { SearchService } from './search/search.service.js';

// Rows or columns that one kind of change adds.
type Extra = (
  tx: Tx,
  reservation: ReservationRow,
  proposedStartsAt: Date | undefined,
) => Promise<{ startsAt?: Date }>;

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
    private readonly writer: ReservationWriter,
    private readonly notifications: NotificationService,
    private readonly points: LoyaltyPoints,
    private readonly searches: SearchService,
  ) {}

  change(
    user: CurrentUserData,
    id: string,
    name: 'accept' | 'refuse' | 'complete' | 'noShow',
  ): Promise<Reservation> {
    return this.run(user, id, name);
  }

  cancel(user: CurrentUserData, id: string, reason: string): Promise<Reservation> {
    return this.run(user, id, 'cancel', (tx) => this.saveCancellation(tx, user, id, reason));
  }

  // Someone leaves a salon: their bookings to come there cannot be kept. Clients are told; the
  // hairdresser hears about the departure itself. Answers how many were cancelled.
  async cancelUpcoming(
    tx: Tx,
    user: CurrentUserData,
    { salonId, hairdresserId }: { salonId: string; hairdresserId: string },
  ): Promise<number> {
    const upcoming = await tx
      .select()
      .from(reservations)
      .where(
        and(
          eq(reservations.salonId, salonId),
          eq(reservations.hairdresserId, hairdresserId),
          inArray(reservations.status, [...CHANGES.cancel.from]),
          gt(reservations.startsAt, this.clock.now()),
        ),
      )
      .orderBy(asc(reservations.id))
      .for('update');
    for (const reservation of upcoming) {
      const { id, clientId } = reservation;
      await this.apply(tx, reservation, 'cancel', () => this.saveCancellation(tx, user, id, ''));
      await this.notifications.tell(tx, [clientId], CHANGES.cancel.tells, id);
    }
    return upcoming.length;
  }

  private async saveCancellation(tx: Tx, user: CurrentUserData, id: string, reason: string) {
    await tx.insert(reservationCancellations).values({
      reservationId: id,
      cancelledBy: user.userId,
      reason,
      cancelledAt: this.clock.now(),
    });
    return {};
  }

  propose(user: CurrentUserData, id: string, input: ProposeTimeDto): Promise<Reservation> {
    const proposedStartsAt = new Date(input.startsAt);
    return this.run(user, id, 'propose', async (tx, reservation) => {
      await this.requireStillThere(tx, reservation);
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
    return this.run(user, id, 'acceptProposal', async (tx, reservation, proposedStartsAt) => {
      await this.requireStillThere(tx, reservation);
      if (!proposedStartsAt) throw new AppError('reservation.status_conflict');
      if (proposedStartsAt <= this.clock.now()) throw new AppError('reservation.already_started');
      return { startsAt: proposedStartsAt };
    });
  }

  refuseProposal(user: CurrentUserData, id: string): Promise<Reservation> {
    return this.run(user, id, 'refuseProposal');
  }

  private async run(
    user: CurrentUserData,
    id: string,
    name: ChangeName,
    extra?: Extra,
  ): Promise<Reservation> {
    await this.db
      .transaction(async (tx) => {
        const reservation = await this.lock(tx, user, id);
        this.requireAllowed(user, reservation, name);
        await this.apply(tx, reservation, name, extra);
        await this.notify(tx, user, reservation, name);
      })
      .catch((error: unknown) => {
        if (isDbError(error, EXCLUSION_VIOLATION)) throw new AppError('reservation.overlap');
        throw error;
      });
    return this.reader.one(id);
  }

  // Everything a change does is saved together.
  private async apply(
    tx: Tx,
    reservation: ReservationRow,
    name: ChangeName,
    extra?: Extra,
  ): Promise<void> {
    const [proposal] = await tx
      .delete(rescheduleProposals)
      .where(eq(rescheduleProposals.reservationId, reservation.id))
      .returning({ startsAt: rescheduleProposals.proposedStartsAt });
    const more = await extra?.(tx, reservation, proposal?.startsAt);
    const { to } = changeRule(name);
    await tx
      .update(reservations)
      .set({ status: to, ...more })
      .where(eq(reservations.id, reservation.id));
    await this.followSearch(tx, { ...reservation, status: to }, name);
    if (to === 'completed') await this.points.afterCompletion(tx, reservation);
    if (to === 'accepted') await this.writer.planAppointment(tx, { ...reservation, ...more });
  }

  // An answer or a cancellation ends the search for someone else; a refusal starts it, and keeps
  // the discount for the booking it may lead to.
  private async followSearch(tx: Tx, reservation: ReservationRow, name: ChangeName) {
    if (name === 'accept') await this.searches.close(tx, reservation, 'original_answered');
    if (name === 'cancel') await this.searches.close(tx, reservation, 'cancelled');
    if (name === 'refuse' && (await this.searches.afterRefusal(tx, reservation))) return;
    if (reservation.status === 'refused' || reservation.status === 'cancelled') {
      await this.discounts.giveBack(tx, reservation.id);
    }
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

  // A booking made at a salon stays there, so it only moves while they still work at it.
  private async requireStillThere(tx: Tx, { salonId, hairdresserId }: ReservationRow) {
    if (!salonId) return;
    // Takes turns with a salon that is closing for good.
    await tx
      .select({ id: hairdressers.userId })
      .from(hairdressers)
      .where(eq(hairdressers.userId, hairdresserId))
      .for('key share');
    const [member] = await tx
      .select({ salonId: salons.id })
      .from(salonMembers)
      .innerJoin(salons, and(eq(salons.id, salonMembers.salonId), ne(salons.status, 'closed')))
      .where(and(eq(salonMembers.hairdresserId, hairdresserId), eq(salons.id, salonId)));
    if (!member) throw new AppError('reservation.time_unavailable');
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
    await this.notifications.tell(tx, people, kind, reservation.id);
  }
}
