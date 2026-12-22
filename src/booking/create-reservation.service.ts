import { Inject, Injectable } from '@nestjs/common';
import { asc, eq, inArray } from 'drizzle-orm';
import { ScheduleService, type SlotCheck } from '../availability/schedule.service.js';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import type { ErrorCode } from '../common/errors/error-codes.js';
import { DB, type Db } from '../db/db.module.js';
import { EXCLUSION_VIOLATION, isDbError } from '../db/errors.js';
import { clientHomes, countries, hairdressers, places } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { JobService } from '../jobs/jobs.service.js';
import { DiscountService } from '../marketing/discount.service.js';
import { NotificationService } from '../notifications/notification.service.js';
import { QuietHours } from '../notifications/quiet-hours.service.js';
import { type BookableOffer, OfferService } from '../professionals/offer.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { CreateReservationDto, Reservation } from './reservation.contracts.js';
import { expireReservation, nudgeMinutes } from './reservation-jobs.js';
import { ReservationReader } from './reservation-reader.service.js';
import { type ReservationRow, ReservationWriter } from './reservation-writer.service.js';
import { SearchService } from './search/search.service.js';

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
    private readonly settings: SettingsService,
    private readonly quiet: QuietHours,
    private readonly offers: OfferService,
    private readonly schedules: ScheduleService,
    private readonly discounts: DiscountService,
    private readonly reader: ReservationReader,
    private readonly jobs: JobService,
    private readonly writer: ReservationWriter,
    private readonly notifications: NotificationService,
    private readonly searches: SearchService,
  ) {}

  async create(clientId: string, input: CreateReservationDto): Promise<Reservation> {
    const offers = await this.offersFor(input);
    const homeId = input.mode === 'client_home' ? await this.homeFor(clientId, offers) : undefined;
    const id = await this.db
      .transaction(async (tx) => {
        const locked = await this.lock(tx, offers);
        // Read again: someone may just have left the salon, or changed a price.
        const current = (await this.offersFor(input, tx)).filter((o) =>
          locked.has(o.hairdresserId),
        );
        const offer = await this.pick(tx, current, new Date(input.startsAt));
        return this.save(tx, clientId, input, offer, homeId);
      })
      .catch((error: unknown) => {
        if (isDbError(error, EXCLUSION_VIOLATION)) throw new AppError('reservation.overlap');
        throw error;
      });
    return this.reader.one(id);
  }

  private async offersFor(input: CreateReservationDto, db?: Tx): Promise<BookableOffer[]> {
    const offers = await this.offers.find(input, db);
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
  private async lock(tx: Tx, offers: BookableOffer[]): Promise<Set<string>> {
    const ids = offers.map((offer) => offer.hairdresserId);
    const rows = await tx
      .select({ id: hairdressers.userId })
      .from(hairdressers)
      .where(inArray(hairdressers.userId, ids))
      .orderBy(asc(hairdressers.userId))
      .for('no key update');
    return new Set(rows.map((row) => row.id));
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
    const travelFee = homeId ? offer.travelFee : 0;
    const discount = await this.discounts.find(tx, {
      clientId,
      salonId: offer.salonId,
      total: offer.price + travelFee,
      currency: offer.currency,
      couponCode: input.couponCode,
      promoCode: input.promoCode,
    });
    const reservation = await this.writer.add(tx, {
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
    });
    const { id, startsAt } = reservation;
    if (discount) await this.discounts.redeem(tx, id, discount);
    const nudges = await this.nudges(tx, reservation);
    await this.notifications.tell(tx, [offer.hairdresserId], 'appointment_requested', id, nudges);
    await this.jobs.schedule(tx, expireReservation, { reservationId: id }, startsAt);
    await this.searches.plan(tx, reservation);
    return id;
  }

  private async nudges(tx: Tx, { startsAt, placeId }: ReservationRow): Promise<Date[]> {
    const { request } = await this.settings.get(nudgeMinutes, tx);
    const times = new Set<number>();
    for (const minutes of request) {
      const usual = new Date(this.clock.now().getTime() + minutes * 60_000);
      const at = await this.quiet.orMorning(tx, usual, startsAt, placeId);
      if (at < startsAt) times.add(at.getTime());
    }
    return [...times].map((time) => new Date(time));
  }
}
