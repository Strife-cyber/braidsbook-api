import { Inject, Injectable } from '@nestjs/common';
import { asc, eq, inArray } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { ScheduleService, type SlotCheck } from '../availability/schedule.service.js';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import type { ErrorCode } from '../common/errors/error-codes.js';
import { DB, type Db } from '../db/db.module.js';
import { EXCLUSION_VIOLATION, isDbError } from '../db/errors.js';
import {
  clientHomes,
  conversationParticipants,
  conversations,
  countries,
  hairdressers,
  notifications,
  places,
  reservations,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { JobService } from '../jobs/jobs.service.js';
import { DiscountService } from '../marketing/discount.service.js';
import { type BookableOffer, OfferService } from '../professionals/offer.service.js';
import type { CreateReservationDto, Reservation } from './reservation.contracts.js';
import { expireReservation } from './reservation-jobs.js';
import { ReservationReader } from './reservation-reader.service.js';

const REFUSALS: Record<Exclude<SlotCheck['state'], 'free'>, ErrorCode> = {
  closed: 'reservation.time_unavailable',
  busy: 'reservation.overlap',
  full: 'reservation.hairdresser_full',
};

@Injectable()
export class CreateReservationService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly offers: OfferService,
    private readonly schedules: ScheduleService,
    private readonly discounts: DiscountService,
    private readonly reader: ReservationReader,
    private readonly jobs: JobService,
  ) {}

  async create(clientId: string, input: CreateReservationDto): Promise<Reservation> {
    const offers = await this.offersFor(input);
    const homeId = input.mode === 'client_home' ? await this.homeFor(clientId, offers) : undefined;
    const id = await this.db
      .transaction(async (tx) => {
        await this.lock(tx, offers);
        const offer = await this.pick(tx, offers, new Date(input.startsAt));
        return this.save(tx, clientId, input, offer, homeId);
      })
      .catch((error: unknown) => {
        if (isDbError(error, EXCLUSION_VIOLATION)) throw new AppError('reservation.overlap');
        throw error;
      });
    return this.reader.one(id);
  }

  private async offersFor(input: CreateReservationDto): Promise<BookableOffer[]> {
    const offers = await this.offers.find(input);
    if (offers.length === 0) throw new AppError('common.not_found');
    const matching = offers.filter(
      (offer) => offer.serviceMode === 'both' || offer.serviceMode === input.mode,
    );
    if (matching.length === 0) throw new AppError('reservation.mode_unavailable');
    return matching;
  }

  private async homeFor(clientId: string, offers: BookableOffer[]): Promise<string> {
    const [home] = await this.db
      .select({ placeId: places.id, currency: countries.currencyCode })
      .from(clientHomes)
      .innerJoin(places, eq(places.id, clientHomes.placeId))
      .innerJoin(countries, eq(countries.code, places.countryCode))
      .where(eq(clientHomes.userId, clientId));
    if (!home) throw new AppError('reservation.home_required');
    if (offers.some((offer) => offer.currency !== home.currency)) {
      throw new AppError('reservation.home_too_far');
    }
    return home.placeId;
  }

  // One booking at a time per hairdresser, so the checks below still hold when it is saved.
  private async lock(tx: Tx, offers: BookableOffer[]): Promise<void> {
    const ids = offers.map((offer) => offer.hairdresserId);
    await tx
      .select({ id: hairdressers.userId })
      .from(hairdressers)
      .where(inArray(hairdressers.userId, ids))
      .orderBy(asc(hairdressers.userId))
      .for('no key update');
  }

  // In a salon, whoever is free with the fewest bookings that day.
  private async pick(tx: Tx, offers: BookableOffer[], startsAt: Date): Promise<BookableOffer> {
    const checks = await this.schedules.check(tx, offers, startsAt);
    const [best] = checks
      .filter((check) => check.state === 'free')
      .sort((a, b) => a.bookingsThatDay - b.bookingsThatDay);
    if (best) return best.offer;
    const [only, ...others] = checks;
    if (!only || only.state === 'free' || others.length > 0) {
      throw new AppError('reservation.time_unavailable');
    }
    throw new AppError(REFUSALS[only.state]);
  }

  // Price and duration come from the service, never from the request.
  private async save(
    tx: Tx,
    clientId: string,
    input: CreateReservationDto,
    offer: BookableOffer,
    homeId: string | undefined,
  ): Promise<string> {
    const id = uuidv7();
    const createdAt = this.clock.now();
    const travelFee = homeId ? offer.travelFee : 0;
    const discount = await this.discounts.find(tx, {
      clientId,
      salonId: offer.salonId,
      total: offer.price + travelFee,
      couponCode: input.couponCode,
      promoCode: input.promoCode,
    });
    await tx.insert(reservations).values({
      id,
      clientId,
      hairdresserId: offer.hairdresserId,
      salonId: offer.salonId,
      hairstyleId: input.hairstyleId,
      startsAt: new Date(input.startsAt),
      durationMinutes: offer.durationMinutes,
      price: offer.price,
      travelFee,
      mode: input.mode,
      placeId: homeId ?? offer.placeId,
      createdAt,
    });
    if (discount) await this.discounts.redeem(tx, id, discount);
    await this.openChat(tx, id, [clientId, offer.hairdresserId], createdAt);
    await tx.insert(notifications).values({
      id: uuidv7(),
      userId: offer.hairdresserId,
      kind: 'appointment_requested',
      reservationId: id,
      createdAt,
    });
    const expiry = { reservationId: id };
    await this.jobs.schedule(tx, expireReservation, expiry, new Date(input.startsAt));
    return id;
  }

  private async openChat(tx: Tx, reservationId: string, people: string[], createdAt: Date) {
    const conversationId = uuidv7();
    await tx.insert(conversations).values({ id: conversationId, reservationId, createdAt });
    await tx
      .insert(conversationParticipants)
      .values(people.map((userId) => ({ conversationId, userId })));
  }
}
