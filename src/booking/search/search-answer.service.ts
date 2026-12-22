import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNull } from 'drizzle-orm';
import { ScheduleService } from '../../availability/schedule.service.js';
import { HairstyleService } from '../../catalogue/hairstyle.service.js';
import { Clock } from '../../common/clock/clock.js';
import { AppError } from '../../common/errors/app-error.js';
import { FileUrls } from '../../common/files/file-urls.js';
import { DB, type Db } from '../../db/db.module.js';
import {
  files,
  hairstyles,
  reservationSearches,
  reservations,
  searchOffers,
  userProfiles,
} from '../../db/schema/index.js';
import type { Tx } from '../../db/tx.js';
import { NotificationService } from '../../notifications/notification.service.js';
import { LiveEvents } from '../../realtime/live-events.js';
import { SettingsService } from '../../settings/settings.service.js';
import { nudgeMinutes } from '../reservation-jobs.js';
import type { ReservationRow } from '../reservation-writer.service.js';
import { CandidateService } from './candidate.service.js';
import type { SearchOfferListDto } from './search.contracts.js';
import { SearchService } from './search.service.js';
import { termsOf } from './search-terms.js';

// The side of the invited hairdressers. Every method works on the caller's own offers.
@Injectable()
export class SearchAnswerService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly fileUrls: FileUrls,
    private readonly hairstyleService: HairstyleService,
    private readonly candidates: CandidateService,
    private readonly schedules: ScheduleService,
    private readonly searches: SearchService,
    private readonly notifications: NotificationService,
    private readonly settings: SettingsService,
    private readonly live: LiveEvents,
  ) {}

  // Offers that can still be answered or withdrawn, soonest deadline first. There are never more
  // than the settings allow per hairdresser, so there are no pages.
  async list(hairdresserId: string): Promise<SearchOfferListDto> {
    const rows = await this.db
      .select({
        reservation: reservations,
        status: searchOffers.status,
        answerBefore: reservationSearches.searchUntil,
        hairstyleName: hairstyles.name,
        clientFirstName: userProfiles.firstName,
        avatarKey: files.storageKey,
      })
      .from(searchOffers)
      .innerJoin(
        reservationSearches,
        eq(reservationSearches.reservationId, searchOffers.reservationId),
      )
      .innerJoin(reservations, eq(reservations.id, searchOffers.reservationId))
      .innerJoin(hairstyles, eq(hairstyles.id, reservations.hairstyleId))
      .innerJoin(userProfiles, eq(userProfiles.userId, reservations.clientId))
      .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
      .where(
        and(
          eq(searchOffers.hairdresserId, hairdresserId),
          inArray(searchOffers.status, ['waiting', 'accepted']),
          isNull(reservationSearches.closedAt),
          gt(reservationSearches.searchUntil, this.clock.now()),
        ),
      )
      .orderBy(asc(reservationSearches.searchUntil), asc(searchOffers.reservationId));
    const images = await this.hairstyleService.imagesOf(
      rows.map((row) => row.reservation.hairstyleId),
    );
    const items = await Promise.all(
      rows.map(async ({ reservation, avatarKey, ...row }) => {
        const [offer] = await this.candidates.terms(undefined, reservation, {
          hairdresserIds: [hairdresserId],
        });
        if (!offer) return [];
        return {
          ...termsOf(offer, reservation.mode),
          reservationId: reservation.id,
          status: row.status,
          answerBefore: row.answerBefore.toISOString(),
          startsAt: reservation.startsAt.toISOString(),
          timezone: offer.timezone,
          mode: reservation.mode,
          hairstyle: {
            id: reservation.hairstyleId,
            name: row.hairstyleName,
            images: images.get(reservation.hairstyleId) ?? [],
          },
          client: {
            firstName: row.clientFirstName,
            avatarUrl: avatarKey ? this.fileUrls.publicUrl(avatarKey) : null,
          },
        };
      }),
    );
    return items.flat();
  }

  async accept(hairdresserId: string, reservationId: string): Promise<void> {
    await this.answer(hairdresserId, reservationId, ['waiting'], async (tx, reservation) => {
      const offers = await this.candidates.terms(tx, reservation, {
        hairdresserIds: [hairdresserId],
      });
      const [check] = await this.schedules.check(tx, offers, reservation.startsAt);
      if (check?.state === 'busy') throw new AppError('reservation.overlap');
      if (check?.state === 'full') throw new AppError('reservation.hairdresser_full');
      if (check?.state !== 'free') throw new AppError('reservation.time_unavailable');
      if (await this.candidates.hasPromised(tx, check.offer, reservation.startsAt)) {
        throw new AppError('reservation.overlap');
      }
      // Told once: the client then watches the answers come in, or already knows.
      const isFirst = !(await this.hasAccepted(tx, reservationId));
      await this.save(tx, hairdresserId, reservationId, 'accepted');
      if (!isFirst) return;
      const { acceptedOffer } = await this.settings.get(nudgeMinutes, tx);
      const now = this.clock.now().getTime();
      const nudges = acceptedOffer.map((minutes) => new Date(now + minutes * 60_000));
      const { clientId } = reservation;
      await this.notifications.tell(tx, [clientId], 'offer_accepted', reservationId, nudges);
    });
  }

  // Also withdraws a yes, as long as the client has not chosen.
  async decline(hairdresserId: string, reservationId: string): Promise<void> {
    const from: Status[] = ['waiting', 'accepted'];
    await this.answer(hairdresserId, reservationId, from, async (tx, reservation) => {
      await this.save(tx, hairdresserId, reservationId, 'declined');
      await this.searches.refill(tx, reservation);
    });
  }

  private async hasAccepted(tx: Tx, reservationId: string): Promise<boolean> {
    const [offer] = await tx
      .select({ status: searchOffers.status })
      .from(searchOffers)
      .where(
        and(eq(searchOffers.reservationId, reservationId), eq(searchOffers.status, 'accepted')),
      )
      .limit(1);
    return offer !== undefined;
  }

  private async answer(
    hairdresserId: string,
    reservationId: string,
    from: Status[],
    act: (tx: Tx, reservation: ReservationRow) => Promise<void>,
  ): Promise<void> {
    const clientId = await this.db.transaction(async (tx) => {
      const mine = and(
        eq(searchOffers.reservationId, reservationId),
        eq(searchOffers.hairdresserId, hairdresserId),
      );
      const [reservation] = await tx
        .select()
        .from(reservations)
        .where(
          and(
            eq(reservations.id, reservationId),
            inArray(
              reservations.id,
              tx.select({ id: searchOffers.reservationId }).from(searchOffers).where(mine),
            ),
          ),
        )
        .for('update');
      if (!reservation) throw new AppError('common.not_found');
      if (!(await this.searches.current(tx, reservationId))) throw new AppError('search.closed');
      const [offer] = await tx
        .select({ status: searchOffers.status })
        .from(searchOffers)
        .where(mine);
      if (!offer || !from.includes(offer.status)) throw new AppError('search.already_answered');
      await act(tx, reservation);
      return reservation.clientId;
    });
    this.live.send([clientId], 'search:changed', { reservationId });
  }

  private async save(tx: Tx, hairdresserId: string, reservationId: string, status: Status) {
    await tx
      .update(searchOffers)
      .set({ status, answeredAt: this.clock.now() })
      .where(
        and(
          eq(searchOffers.reservationId, reservationId),
          eq(searchOffers.hairdresserId, hairdresserId),
        ),
      );
  }
}

type Status = (typeof searchOffers.$inferSelect)['status'];
