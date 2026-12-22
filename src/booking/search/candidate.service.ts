import { Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { overlaps, type Period } from '../../availability/free-times.js';
import { ScheduleService } from '../../availability/schedule.service.js';
import { reservationSearches, reservations, searchOffers } from '../../db/schema/index.js';
import type { Tx } from '../../db/tx.js';
import { type BookableOffer, OfferService } from '../../professionals/offer.service.js';
import type { ReservationRow } from '../reservation-writer.service.js';
import type { SearchSettings } from './search-plan.js';

const periodOf = (startsAt: Date, minutes: number): Period => ({
  start: startsAt.getTime(),
  end: startsAt.getTime() + minutes * 60_000,
});

type OpenOffer = { status: string; startsAt: Date; durationMinutes: number };

const isPromised = (open: OpenOffer[], offer: BookableOffer, startsAt: Date): boolean =>
  open.some(
    (other) =>
      other.status === 'accepted' &&
      overlaps(
        periodOf(startsAt, offer.durationMinutes),
        periodOf(other.startsAt, other.durationMinutes),
      ),
  );

@Injectable()
export class CandidateService {
  constructor(
    private readonly offers: OfferService,
    private readonly schedules: ScheduleService,
  ) {}

  // Independents who do this hairstyle there and are free then, nearest first. Someone already
  // asked for this booking is never asked again.
  async find(
    tx: Tx,
    reservation: ReservationRow,
    radiusKm: number,
    settings: SearchSettings,
  ): Promise<BookableOffer[]> {
    const nearby = await this.terms(tx, reservation, { radiusKm });
    const asked = await tx
      .select({ id: searchOffers.hairdresserId })
      .from(searchOffers)
      .where(eq(searchOffers.reservationId, reservation.id));
    const known = new Set([reservation.hairdresserId, ...asked.map((row) => row.id)]);
    const fresh = nearby.filter((offer) => !known.has(offer.hairdresserId));
    if (fresh.length === 0) return [];
    const open = await this.openOffers(tx, fresh);
    const checks = await this.schedules.check(tx, fresh, reservation.startsAt);
    return checks
      .filter(({ offer, state }) => {
        const mine = open.filter((other) => other.hairdresserId === offer.hairdresserId);
        const promised = isPromised(mine, offer, reservation.startsAt);
        return state === 'free' && !promised && mine.length < settings.maxOpenPerHairdresser;
      })
      .map((check) => check.offer);
  }

  // What these people charge for this booking, measured from where it takes place.
  async terms(
    tx: Tx | undefined,
    reservation: ReservationRow,
    only: { radiusKm?: number; hairdresserIds?: string[] },
  ): Promise<BookableOffer[]> {
    const found = await this.offers.find(
      {
        hairstyleId: reservation.hairstyleId,
        hairdresserIds: only.hairdresserIds,
        around: { placeId: reservation.placeId, radiusKm: only.radiusKm },
        independentOnly: true,
      },
      tx,
    );
    return found.filter(
      (offer) =>
        offer.sameCurrency &&
        (offer.serviceMode === 'both' || offer.serviceMode === reservation.mode),
    );
  }

  // Whether they already said yes to another client for that time.
  async hasPromised(tx: Tx, offer: BookableOffer, startsAt: Date): Promise<boolean> {
    return isPromised(await this.openOffers(tx, [offer]), offer, startsAt);
  }

  private openOffers(tx: Tx, people: BookableOffer[]) {
    return tx
      .select({
        hairdresserId: searchOffers.hairdresserId,
        status: searchOffers.status,
        startsAt: reservations.startsAt,
        durationMinutes: reservations.durationMinutes,
      })
      .from(searchOffers)
      .innerJoin(
        reservationSearches,
        eq(reservationSearches.reservationId, searchOffers.reservationId),
      )
      .innerJoin(reservations, eq(reservations.id, searchOffers.reservationId))
      .where(
        and(
          inArray(
            searchOffers.hairdresserId,
            people.map((offer) => offer.hairdresserId),
          ),
          inArray(searchOffers.status, ['waiting', 'accepted']),
          isNull(reservationSearches.closedAt),
        ),
      );
  }
}
