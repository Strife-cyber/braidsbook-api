import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { ScheduleService } from '../../availability/schedule.service.js';
import { Clock } from '../../common/clock/clock.js';
import { AppError } from '../../common/errors/app-error.js';
import { FileUrls } from '../../common/files/file-urls.js';
import { DB, type Db } from '../../db/db.module.js';
import { EXCLUSION_VIOLATION, isDbError } from '../../db/errors.js';
import {
  files,
  hairdressers,
  places,
  reservationCancellations,
  reservationSearches,
  reservations,
  searchOffers,
  userProfiles,
} from '../../db/schema/index.js';
import type { Tx } from '../../db/tx.js';
import { placeColumns } from '../../geography/place.queries.js';
import { DiscountService } from '../../marketing/discount.service.js';
import { NotificationService } from '../../notifications/notification.service.js';
import { hairdresserRating } from '../../professionals/hairdresser.queries.js';
import type { BookableOffer } from '../../professionals/offer.service.js';
import { PenaltyService } from '../penalty.service.js';
import type { Reservation } from '../reservation.contracts.js';
import { ReservationReader } from '../reservation-reader.service.js';
import { type ReservationRow, ReservationWriter } from '../reservation-writer.service.js';
import { CandidateService } from './candidate.service.js';
import type { ReservationSearchDto } from './search.contracts.js';
import { SearchService } from './search.service.js';
import { termsOf } from './search-terms.js';

// No id: that hairdresser was booked in the meantime.
type Choice = { id?: string; missedBy?: string };

// The client's side of a search.
@Injectable()
export class SearchChoiceService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly fileUrls: FileUrls,
    private readonly candidates: CandidateService,
    private readonly schedules: ScheduleService,
    private readonly searches: SearchService,
    private readonly discounts: DiscountService,
    private readonly notifications: NotificationService,
    private readonly penalties: PenaltyService,
    private readonly writer: ReservationWriter,
    private readonly reader: ReservationReader,
  ) {}

  async read(clientId: string, reservationId: string): Promise<ReservationSearchDto> {
    const [found] = await this.db
      .select({ reservation: reservations, search: reservationSearches })
      .from(reservationSearches)
      .innerJoin(reservations, eq(reservations.id, reservationSearches.reservationId))
      .where(and(eq(reservations.id, reservationId), eq(reservations.clientId, clientId)));
    if (!found) throw new AppError('common.not_found');
    const { reservation, search } = found;
    const offers = await this.db
      .select({
        id: searchOffers.hairdresserId,
        status: searchOffers.status,
        newReservationId: searchOffers.newReservationId,
      })
      .from(searchOffers)
      .where(eq(searchOffers.reservationId, reservationId));
    const accepted = offers.filter((offer) => offer.status === 'accepted').map((offer) => offer.id);
    return {
      reservationId,
      isOpen: !search.closedAt && search.searchUntil > this.clock.now(),
      startedAt: search.startedAt.toISOString(),
      searchUntil: search.searchUntil.toISOString(),
      outcome: search.outcome,
      askedCount: offers.length,
      newReservationId: offers.find((offer) => offer.newReservationId)?.newReservationId ?? null,
      offers: await this.cards(reservation, accepted),
    };
  }

  // All or nothing: the first booking ends, the new one is accepted, the discount moves, the
  // search closes. Choosing the same person twice gives the same booking.
  async choose(
    clientId: string,
    reservationId: string,
    hairdresserId: string,
  ): Promise<Reservation> {
    const work = this.db.transaction(async (tx): Promise<Choice> => {
      const reservation = await this.lock(tx, clientId, reservationId);
      const offer = await this.offerOf(tx, reservationId, hairdresserId);
      if (offer?.newReservationId) return { id: offer.newReservationId };
      if (!(await this.searches.current(tx, reservationId))) throw new AppError('search.closed');
      if (offer?.status !== 'accepted') throw new AppError('search.offer_unavailable');
      const terms = await this.stillFree(tx, reservation, hairdresserId);
      if (!terms) {
        await this.setOffer(tx, reservationId, hairdresserId, { status: 'closed' });
        await this.searches.refill(tx, reservation);
        return {};
      }
      return this.replace(tx, reservation, terms);
    });
    const result = await work.catch((error: unknown) => {
      if (isDbError(error, EXCLUSION_VIOLATION)) throw new AppError('search.offer_unavailable');
      throw error;
    });
    if (!result.id) throw new AppError('search.offer_unavailable');
    if (result.missedBy) await this.penalties.afterMissedAnswer(result.missedBy);
    return this.reader.one(result.id);
  }

  // The first hairdresser can still answer if they had not refused.
  async stop(clientId: string, reservationId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const reservation = await this.lock(tx, clientId, reservationId);
      if (!(await this.searches.current(tx, reservationId))) throw new AppError('search.closed');
      await this.searches.close(tx, reservation, 'cancelled');
    });
  }

  private async replace(tx: Tx, old: ReservationRow, offer: BookableOffer): Promise<Choice> {
    const isHomeVisit = old.mode === 'client_home';
    const travelFee = isHomeVisit ? offer.travelFee : 0;
    const created = await this.writer.add(tx, {
      clientId: old.clientId,
      hairdresserId: offer.hairdresserId,
      hairstyleId: old.hairstyleId,
      startsAt: old.startsAt,
      durationMinutes: offer.durationMinutes,
      price: offer.price,
      travelFee,
      mode: old.mode,
      placeId: isHomeVisit ? old.placeId : offer.placeId,
      status: 'accepted',
    });
    await this.writer.planCompletion(tx, created.id, created.startsAt);
    await this.discounts.move(tx, old.id, created.id, offer.price + travelFee);
    await this.setOffer(tx, old.id, offer.hairdresserId, {
      status: 'chosen',
      newReservationId: created.id,
    });
    await this.searches.close(tx, old, 'client_chose');
    await this.notifications.tell(tx, [offer.hairdresserId], 'offer_chosen', created.id);
    if (old.status !== 'pending') return { id: created.id };
    // Never answered: cancelled by the system, which the penalty rule counts.
    await tx.update(reservations).set({ status: 'cancelled' }).where(eq(reservations.id, old.id));
    await tx
      .insert(reservationCancellations)
      .values({ reservationId: old.id, cancelledAt: this.clock.now() });
    await this.notifications.tell(tx, [old.hairdresserId], 'appointment_cancelled', old.id);
    return { id: created.id, missedBy: old.hairdresserId };
  }

  // Locks the hairdresser as a normal booking does, so the slot cannot go in the meantime.
  private async stillFree(
    tx: Tx,
    reservation: ReservationRow,
    hairdresserId: string,
  ): Promise<BookableOffer | undefined> {
    await tx
      .select({ id: hairdressers.userId })
      .from(hairdressers)
      .where(eq(hairdressers.userId, hairdresserId))
      .for('no key update');
    const terms = await this.candidates.terms(tx, reservation, { hairdresserIds: [hairdresserId] });
    const [check] = await this.schedules.check(tx, terms, reservation.startsAt);
    return check?.state === 'free' ? check.offer : undefined;
  }

  private async lock(tx: Tx, clientId: string, id: string): Promise<ReservationRow> {
    const [reservation] = await tx
      .select()
      .from(reservations)
      .where(and(eq(reservations.id, id), eq(reservations.clientId, clientId)))
      .for('update');
    if (!reservation) throw new AppError('common.not_found');
    return reservation;
  }

  private async offerOf(tx: Tx, reservationId: string, hairdresserId: string) {
    const [offer] = await tx
      .select()
      .from(searchOffers)
      .where(this.isOffer(reservationId, hairdresserId));
    return offer;
  }

  private async setOffer(
    tx: Tx,
    reservationId: string,
    hairdresserId: string,
    values: Partial<typeof searchOffers.$inferInsert>,
  ): Promise<void> {
    await tx.update(searchOffers).set(values).where(this.isOffer(reservationId, hairdresserId));
  }

  private isOffer(reservationId: string, hairdresserId: string) {
    return and(
      eq(searchOffers.reservationId, reservationId),
      eq(searchOffers.hairdresserId, hairdresserId),
    );
  }

  // Nearest first, as the terms come.
  private async cards(reservation: ReservationRow, hairdresserIds: string[]) {
    if (hairdresserIds.length === 0) return [];
    const [terms, people] = await Promise.all([
      this.candidates.terms(undefined, reservation, { hairdresserIds }),
      this.db
        .select({
          id: hairdressers.userId,
          firstName: userProfiles.firstName,
          lastName: userProfiles.lastName,
          avatarKey: files.storageKey,
          average: hairdresserRating.average,
          count: hairdresserRating.count,
          place: placeColumns,
        })
        .from(hairdressers)
        .innerJoin(userProfiles, eq(userProfiles.userId, hairdressers.userId))
        .innerJoin(places, eq(places.id, hairdressers.placeId))
        .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
        .where(inArray(hairdressers.userId, hairdresserIds)),
    ]);
    return terms.flatMap((offer) => {
      const person = people.find((row) => row.id === offer.hairdresserId);
      if (!person) return [];
      const { avatarKey, average, count: ratings, place, ...names } = person;
      const avatarUrl = avatarKey ? this.fileUrls.publicUrl(avatarKey) : null;
      return {
        ...termsOf(offer, reservation.mode),
        hairdresser: { ...names, avatarUrl, rating: { average, count: ratings } },
        place,
      };
    });
  }
}
