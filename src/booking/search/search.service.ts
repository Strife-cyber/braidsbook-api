import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, count, eq, inArray, isNull } from 'drizzle-orm';
import { Clock } from '../../common/clock/clock.js';
import { DB, type Db } from '../../db/db.module.js';
import {
  hairstyles,
  reservationSearches,
  reservations,
  searchOffers,
} from '../../db/schema/index.js';
import type { Tx } from '../../db/tx.js';
import { JobService } from '../../jobs/jobs.service.js';
import { DiscountService } from '../../marketing/discount.service.js';
import { NotificationService } from '../../notifications/notification.service.js';
import { QuietHours } from '../../notifications/quiet-hours.service.js';
import { SettingsService } from '../../settings/settings.service.js';
import type { ReservationRow } from '../reservation-writer.service.js';
import { CandidateService } from './candidate.service.js';
import {
  closeSearch,
  latestEnd,
  openingTime,
  openSearch,
  radiusAt,
  type SearchSettings,
  searchEnd,
  searchSettings,
  widenings,
  widenSearch,
} from './search-plan.js';

type SearchRow = typeof reservationSearches.$inferSelect;
type Outcome = NonNullable<SearchRow['outcome']>;

// Looks for another hairdresser when the first one refuses or does not answer. Everything here
// runs with the reservation row locked, so no two steps of one search overlap.
@Injectable()
export class SearchService implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly jobs: JobService,
    private readonly settings: SettingsService,
    private readonly candidates: CandidateService,
    private readonly discounts: DiscountService,
    private readonly notifications: NotificationService,
    private readonly quiet: QuietHours,
  ) {}

  onModuleInit(): void {
    this.jobs.handle(openSearch, ({ reservationId }) =>
      this.locked(reservationId, (tx, reservation) => this.open(tx, reservation)),
    );
    this.jobs.handle(widenSearch, ({ reservationId, radiusKm }) =>
      this.locked(reservationId, async (tx, reservation) => {
        if (await this.current(tx, reservationId)) await this.invite(tx, reservation, radiusKm);
      }),
    );
    this.jobs.handle(closeSearch, ({ reservationId }) =>
      this.locked(reservationId, (tx, reservation) => this.endOnTime(tx, reservation)),
    );
  }

  // At booking time: search later if the hairdresser has not answered by then.
  async plan(tx: Tx, reservation: ReservationRow): Promise<void> {
    if (!(await this.isPossible(tx, reservation))) return;
    const settings = await this.settings.get(searchSettings, tx);
    const at = openingTime(this.clock.now(), reservation.startsAt, settings);
    if (at) await this.planOpening(tx, reservation, at, settings);
  }

  // A refusal starts the search now. False when there will be none.
  async afterRefusal(tx: Tx, reservation: ReservationRow): Promise<boolean> {
    const [search] = await this.searchOf(tx, reservation.id);
    if (search) return search.closedAt === null;
    if (!(await this.isPossible(tx, reservation))) return false;
    const now = this.clock.now();
    const settings = await this.settings.get(searchSettings, tx);
    if (!searchEnd(now, reservation.startsAt, settings)) return false;
    await this.planOpening(tx, reservation, now, settings);
    return true;
  }

  // Nobody answers an offer at night, so the search waits for the morning when there is time.
  private async planOpening(
    tx: Tx,
    { id: reservationId, startsAt, placeId }: ReservationRow,
    usual: Date,
    settings: SearchSettings,
  ): Promise<void> {
    const at = await this.quiet.orMorning(tx, usual, latestEnd(startsAt, settings), placeId);
    await this.jobs.schedule(tx, openSearch, { reservationId }, at);
  }

  // Someone said no: the freed place goes to the next nearest.
  async refill(tx: Tx, reservation: ReservationRow): Promise<void> {
    const search = await this.current(tx, reservation.id);
    if (!search) return;
    const settings = await this.settings.get(searchSettings, tx);
    const now = this.clock.now();
    const radiusKm = radiusAt(now, search.startedAt, search.searchUntil, settings);
    await this.invite(tx, reservation, radiusKm);
  }

  // Does nothing when no search is open. A closed search never opens again.
  async close(tx: Tx, reservation: ReservationRow, outcome: Outcome): Promise<void> {
    const closed = await tx
      .update(reservationSearches)
      .set({ closedAt: this.clock.now(), outcome })
      .where(
        and(
          eq(reservationSearches.reservationId, reservation.id),
          isNull(reservationSearches.closedAt),
        ),
      )
      .returning({ id: reservationSearches.reservationId });
    if (closed.length === 0) return;
    const accepted = await tx
      .select({ id: searchOffers.hairdresserId })
      .from(searchOffers)
      .where(
        and(eq(searchOffers.reservationId, reservation.id), eq(searchOffers.status, 'accepted')),
      );
    await tx
      .update(searchOffers)
      .set({ status: 'closed' })
      .where(
        and(
          eq(searchOffers.reservationId, reservation.id),
          inArray(searchOffers.status, ['waiting', 'accepted']),
        ),
      );
    const people = accepted.map((offer) => offer.id);
    const isWithoutResult = outcome === 'expired' || outcome === 'nobody_found';
    if (isWithoutResult) people.push(reservation.clientId);
    await this.notifications.tell(tx, people, 'search_closed', reservation.id);
    // The discount was kept for the new booking; without one it goes back to the client.
    if (outcome !== 'client_chose' && reservation.status === 'refused') {
      await this.discounts.giveBack(tx, reservation.id);
    }
  }

  // The open search of a reservation, while there is still time.
  async current(tx: Tx, reservationId: string): Promise<SearchRow | undefined> {
    const [search] = await this.searchOf(tx, reservationId);
    const isOpen = search && !search.closedAt && search.searchUntil > this.clock.now();
    return isOpen ? search : undefined;
  }

  private async open(tx: Tx, reservation: ReservationRow): Promise<void> {
    if (reservation.status !== 'pending' && reservation.status !== 'refused') return;
    if ((await this.searchOf(tx, reservation.id)).length > 0) return;
    const settings = await this.settings.get(searchSettings, tx);
    const startedAt = this.clock.now();
    const searchUntil = searchEnd(startedAt, reservation.startsAt, settings);
    if (!settings.enabled || !searchUntil) {
      if (reservation.status === 'refused') await this.discounts.giveBack(tx, reservation.id);
      return;
    }
    const { id: reservationId } = reservation;
    await tx.insert(reservationSearches).values({ reservationId, startedAt, searchUntil });
    // Each job carries its radius, so changing the settings does not disturb a running search.
    const [first, ...later] = widenings(startedAt, searchUntil, settings);
    for (const { at, radiusKm } of later) {
      await this.jobs.schedule(tx, widenSearch, { reservationId, radiusKm }, at);
    }
    await this.jobs.schedule(tx, closeSearch, { reservationId }, searchUntil);
    await this.invite(tx, reservation, first?.radiusKm ?? settings.startKm);
  }

  private async invite(tx: Tx, reservation: ReservationRow, radiusKm: number): Promise<void> {
    const settings = await this.settings.get(searchSettings, tx);
    const [open] = await tx
      .select({ total: count() })
      .from(searchOffers)
      .where(
        and(
          eq(searchOffers.reservationId, reservation.id),
          inArray(searchOffers.status, ['waiting', 'accepted']),
        ),
      );
    const places = settings.maxOpenOffers - (open?.total ?? 0);
    if (places <= 0) return;
    const found = await this.candidates.find(tx, reservation, radiusKm, settings);
    const people = found.slice(0, places).map((offer) => offer.hairdresserId);
    if (people.length > 0) {
      await tx
        .insert(searchOffers)
        .values(people.map((hairdresserId) => ({ reservationId: reservation.id, hairdresserId })));
      await this.notifications.tell(tx, people, 'offer_received', reservation.id);
    } else if (radiusKm >= settings.maxKm && open?.total === 0) {
      await this.close(tx, reservation, 'nobody_found');
    }
  }

  private async endOnTime(tx: Tx, reservation: ReservationRow): Promise<void> {
    const [search] = await this.searchOf(tx, reservation.id);
    if (!search || search.searchUntil > this.clock.now()) return;
    const [accepted] = await tx
      .select({ total: count() })
      .from(searchOffers)
      .where(
        and(eq(searchOffers.reservationId, reservation.id), eq(searchOffers.status, 'accepted')),
      );
    await this.close(tx, reservation, accepted?.total ? 'expired' : 'nobody_found');
  }

  // Bookings at a salon and a hairdresser's own hairstyles have no equivalent elsewhere.
  private async isPossible(tx: Tx, reservation: ReservationRow): Promise<boolean> {
    if (reservation.salonId) return false;
    if (!(await this.settings.get(searchSettings, tx)).enabled) return false;
    const [hairstyle] = await tx
      .select({ isOfficial: hairstyles.isOfficial })
      .from(hairstyles)
      .where(eq(hairstyles.id, reservation.hairstyleId));
    return hairstyle?.isOfficial ?? false;
  }

  private searchOf(tx: Tx, reservationId: string): Promise<SearchRow[]> {
    return tx
      .select()
      .from(reservationSearches)
      .where(eq(reservationSearches.reservationId, reservationId));
  }

  private async locked(
    reservationId: string,
    step: (tx: Tx, reservation: ReservationRow) => Promise<void>,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [reservation] = await tx
        .select()
        .from(reservations)
        .where(eq(reservations.id, reservationId))
        .for('update');
      if (reservation) await step(tx, reservation);
    });
  }
}
