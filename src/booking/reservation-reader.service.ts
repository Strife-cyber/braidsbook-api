import { Inject, Injectable } from '@nestjs/common';
import { eq, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { HairstyleService } from '../catalogue/hairstyle.service.js';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { moneySchema } from '../common/money/money.js';
import { DB, type Db } from '../db/db.module.js';
import {
  conversations,
  countries,
  couponRedemptions,
  files,
  hairstyles,
  places,
  promoCodeRedemptions,
  rescheduleProposals,
  reservationCancellations,
  reservations,
  reviews,
  salons,
  userProfiles,
} from '../db/schema/index.js';
import { placeColumns } from '../geography/place.queries.js';
import type { Reservation } from './reservation.contracts.js';

const client = alias(userProfiles, 'client');
const clientAvatar = alias(files, 'client_avatar');
const hairdresser = alias(userProfiles, 'hairdresser');
const hairdresserAvatar = alias(files, 'hairdresser_avatar');

const person = (
  profile: typeof client | typeof hairdresser,
  avatar: typeof clientAvatar | typeof hairdresserAvatar,
) => ({
  id: profile.userId,
  firstName: profile.firstName,
  lastName: profile.lastName,
  phone: profile.phone,
  avatarKey: avatar.storageKey,
});

const columns = {
  id: reservations.id,
  status: reservations.status,
  startsAt: reservations.startsAt,
  durationMinutes: reservations.durationMinutes,
  mode: reservations.mode,
  price: reservations.price,
  travelFee: reservations.travelFee,
  discount: sql<number>`coalesce(${couponRedemptions.amount}, ${promoCodeRedemptions.amount}, 0)::int`,
  // Prices are in the currency of where it happens; a booking never crosses currencies.
  currency: countries.currencyCode,
  createdAt: reservations.createdAt,
  hairstyleId: hairstyles.id,
  hairstyleName: hairstyles.name,
  salonId: salons.id,
  salonName: salons.name,
  salonPhone: salons.phone,
  conversationId: conversations.id,
  proposedStartsAt: rescheduleProposals.proposedStartsAt,
  proposalReason: rescheduleProposals.reason,
  cancelledAt: reservationCancellations.cancelledAt,
  cancelledBy: reservationCancellations.cancelledBy,
  cancellationReason: reservationCancellations.reason,
  isReviewed: sql<boolean>`${reviews.reservationId} IS NOT NULL`,
  place: placeColumns,
  client: person(client, clientAvatar),
  hairdresser: person(hairdresser, hairdresserAvatar),
};

type Row = Awaited<ReturnType<ReservationReader['rows']>>[number];
type PersonRow = Row['client'];

// Before a yes, a number would let the client arrange things outside the app. In a salon it is the
// number of the salon, never the employee's own.
const SHARES_PHONE: Row['status'][] = ['accepted', 'rescheduling', 'completed'];
const professionalPhone = (row: Row) =>
  SHARES_PHONE.includes(row.status) ? (row.salonPhone ?? row.hairdresser.phone) || null : null;

// Turns bookings into what the API answers. Callers check first who may see them.
@Injectable()
export class ReservationReader {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly fileUrls: FileUrls,
    private readonly hairstyleService: HairstyleService,
  ) {}

  async one(reservationId: string): Promise<Reservation> {
    const [found] = await this.present(await this.rows(eq(reservations.id, reservationId)));
    if (!found) throw new AppError('common.not_found');
    return found;
  }

  rows(where: SQL | undefined) {
    return this.db
      .select(columns)
      .from(reservations)
      .innerJoin(places, eq(places.id, reservations.placeId))
      .innerJoin(countries, eq(countries.code, places.countryCode))
      .innerJoin(hairstyles, eq(hairstyles.id, reservations.hairstyleId))
      .innerJoin(client, eq(client.userId, reservations.clientId))
      .leftJoin(clientAvatar, eq(clientAvatar.id, client.avatarFileId))
      .innerJoin(hairdresser, eq(hairdresser.userId, reservations.hairdresserId))
      .leftJoin(hairdresserAvatar, eq(hairdresserAvatar.id, hairdresser.avatarFileId))
      .leftJoin(salons, eq(salons.id, reservations.salonId))
      .leftJoin(conversations, eq(conversations.reservationId, reservations.id))
      .leftJoin(rescheduleProposals, eq(rescheduleProposals.reservationId, reservations.id))
      .leftJoin(
        reservationCancellations,
        eq(reservationCancellations.reservationId, reservations.id),
      )
      .leftJoin(couponRedemptions, eq(couponRedemptions.reservationId, reservations.id))
      .leftJoin(promoCodeRedemptions, eq(promoCodeRedemptions.reservationId, reservations.id))
      .leftJoin(reviews, eq(reviews.reservationId, reservations.id))
      .where(where);
  }

  async present(rows: Row[]): Promise<Reservation[]> {
    const images = await this.hairstyleService.imagesOf([
      ...new Set(rows.map((row) => row.hairstyleId)),
    ]);
    return rows.map((row) => {
      const currency = moneySchema.shape.currency.parse(row.currency);
      const money = (amount: number) => ({ amount, currency });
      return {
        id: row.id,
        status: row.status,
        startsAt: row.startsAt.toISOString(),
        durationMinutes: row.durationMinutes,
        mode: row.mode,
        place: row.place,
        hairstyle: {
          id: row.hairstyleId,
          name: row.hairstyleName,
          images: images.get(row.hairstyleId) ?? [],
        },
        price: money(row.price),
        travelFee: money(row.travelFee),
        discount: money(row.discount),
        total: money(row.price + row.travelFee - row.discount),
        client: this.toPerson(row.client),
        hairdresser: { ...this.toPerson(row.hairdresser), phone: professionalPhone(row) },
        salon: row.salonId && row.salonName ? { id: row.salonId, name: row.salonName } : null,
        conversationId: row.conversationId,
        proposal: row.proposedStartsAt
          ? { startsAt: row.proposedStartsAt.toISOString(), reason: row.proposalReason ?? '' }
          : null,
        cancellation: row.cancelledAt
          ? {
              by: cancelledBy(row),
              reason: row.cancellationReason ?? '',
              cancelledAt: row.cancelledAt.toISOString(),
            }
          : null,
        isReviewed: row.isReviewed,
        createdAt: row.createdAt.toISOString(),
      };
    });
  }

  private toPerson({ avatarKey, ...rest }: PersonRow) {
    return { ...rest, avatarUrl: avatarKey ? this.fileUrls.publicUrl(avatarKey) : null };
  }
}

function cancelledBy(row: Row) {
  if (!row.cancelledBy) return 'system';
  if (row.cancelledBy === row.client.id) return 'client';
  return row.cancelledBy === row.hairdresser.id ? 'hairdresser' : 'other';
}
