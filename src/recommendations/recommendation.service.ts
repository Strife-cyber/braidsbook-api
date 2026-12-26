import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { HairstyleService } from '../catalogue/hairstyle.service.js';
import { UsualPriceService } from '../catalogue/usual-price.service.js';
import { Clock } from '../common/clock/clock.js';
import { FileUrls } from '../common/files/file-urls.js';
import { moneySchema } from '../common/money/money.js';
import { DB, type Db } from '../db/db.module.js';
import { userProfiles } from '../db/schema/index.js';
import { HomeService } from '../geography/home.service.js';
import type { ListRecommendationsDto, RecommendationListDto } from './recommendation.contracts.js';
import {
  type Area,
  bookingsOf,
  favoritesOf,
  offersIn,
  popularityWith,
  relatedTo,
} from './recommendation.queries.js';
import { pairKey, type Recommendation, rankStyles } from './style-scoring.js';

type OfferRow = Awaited<ReturnType<typeof offersIn>>[number];
type Place = { area: RecommendationListDto['area']; near: Area };

// Computed on read from the caller's own bookings, so there is no other owner to check.
@Injectable()
export class RecommendationService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly fileUrls: FileUrls,
    private readonly homes: HomeService,
    private readonly hairstyles: HairstyleService,
    private readonly prices: UsualPriceService,
  ) {}

  async hairstylesFor(
    clientId: string,
    query: ListRecommendationsDto,
  ): Promise<RecommendationListDto> {
    const now = this.clock.now();
    const { area, near } = await this.placeOf(clientId, query);
    const [offers, history, favorites] = await Promise.all([
      offersIn(this.db, near, now),
      bookingsOf(this.db, clientId),
      favoritesOf(this.db, clientId),
    ]);
    const booked = [...new Set(history.map(({ hairstyleId }) => hairstyleId))];
    const nearby = [...new Set(offers.map(({ hairdresserId }) => hairdresserId))];
    const [usualPrices, related, popularity] = await Promise.all([
      this.usualPrices([...offers, ...history]),
      relatedTo(this.db, clientId, booked),
      popularityWith(this.db, clientId, nearby),
    ]);
    const signals = { offers, history, favorites, usualPrices, related, popularity, now };
    const ranked = rankStyles(signals, query.limit);
    const images = await this.hairstyles.imagesOf(ranked.map(({ offer }) => offer.hairstyleId));
    return {
      area,
      items: ranked.map((item) => this.toItem(item, images.get(item.offer.hairstyleId) ?? [])),
    };
  }

  private async placeOf(clientId: string, query: ListRecommendationsDto): Promise<Place> {
    const { latitude, longitude, radiusKm } = query;
    if (latitude !== undefined && longitude !== undefined) {
      return { area: 'point', near: { latitude, longitude, radiusKm } };
    }
    const { place } = await this.homes.of(clientId);
    if (place) {
      const { latitude, longitude } = place;
      return { area: 'home', near: { latitude, longitude, radiusKm } };
    }
    const [profile] = await this.db
      .select({ countryCode: userProfiles.countryCode })
      .from(userProfiles)
      .where(eq(userProfiles.userId, clientId));
    return { area: 'country', near: { radiusKm, countryCode: profile?.countryCode } };
  }

  // Prices are only ever compared inside one country, so currencies never mix.
  private async usualPrices(rows: { countryCode: string }[]): Promise<Map<string, number>> {
    const codes = [...new Set(rows.map(({ countryCode }) => countryCode))];
    const lists = await Promise.all(
      codes.map(async (code) =>
        (await this.prices.list(code)).map(
          ({ hairstyleId, price }) => [pairKey(code, hairstyleId), price.amount] as const,
        ),
      ),
    );
    return new Map(lists.flat());
  }

  private toItem(item: Recommendation<OfferRow>, images: string[]) {
    const { offer, reasons, basedOn, bookedBefore, hairdresserCount } = item;
    const currency = moneySchema.shape.currency.parse(offer.currency);
    return {
      id: offer.hairstyleId,
      name: offer.hairstyleName,
      type: offer.hairstyleType,
      images,
      bookedBefore,
      reasons,
      basedOn,
      hairdresserCount,
      bestOffer: {
        serviceId: offer.serviceId,
        price: { amount: offer.price, currency },
        durationMinutes: offer.durationMinutes,
        distanceKm: offer.distanceKm,
        hairdresser: {
          id: offer.hairdresserId,
          firstName: offer.firstName,
          lastName: offer.lastName,
          avatarUrl: offer.avatarKey ? this.fileUrls.publicUrl(offer.avatarKey) : null,
        },
        salon:
          offer.salonId && offer.salonName ? { id: offer.salonId, name: offer.salonName } : null,
        rating: { average: offer.ratingAverage, count: offer.ratingCount },
      },
    };
  }
}
