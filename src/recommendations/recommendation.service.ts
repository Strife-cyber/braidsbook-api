import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { ScheduleService } from '../availability/schedule.service.js';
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
  dislikedBy,
  favoritesOf,
  type OfferRow,
  offersIn,
  popularityWith,
  relatedTo,
} from './recommendation.queries.js';
import {
  bestOffers,
  type OfferSignals,
  pairKey,
  type Recommendation,
  rankStyles,
} from './style-scoring.js';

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
    private readonly schedules: ScheduleService,
  ) {}

  async hairstylesFor(
    clientId: string,
    query: ListRecommendationsDto,
  ): Promise<RecommendationListDto> {
    const now = this.clock.now();
    const { area, near } = await this.placeOf(clientId, query);
    const [history, favorites, hidden] = await Promise.all([
      bookingsOf(this.db, clientId),
      favoritesOf(this.db, clientId),
      dislikedBy(this.db, clientId),
    ]);
    const client = { history, favorites, usualPrices: await this.usualPrices(history), now };
    const { offers, hairdressers } = await this.offersFor(client, near, hidden);
    const booked = [...new Set(history.map(({ hairstyleId }) => hairstyleId))];
    const nearby = [...new Set([...hairdressers.values()].flatMap((ids) => [...ids]))];
    const [related, popularity] = await Promise.all([
      relatedTo(this.db, clientId, booked),
      popularityWith(this.db, clientId, nearby),
    ]);
    const ranked = rankStyles({ ...client, offers, related, popularity }, query.limit);
    const images = await this.hairstyles.imagesOf(ranked.map(({ offer }) => offer.hairstyleId));
    return {
      area,
      items: ranked.map((item) => {
        const { hairstyleId } = item.offer;
        const hairdresserCount = hairdressers.get(hairstyleId)?.size ?? 0;
        return this.toItem(item, hairdresserCount, images.get(hairstyleId) ?? []);
      }),
    };
  }

  // The best offer of each hairstyle, and everyone who offers it. Every offer is compared, but only
  // the best ones stay in memory. Adds the usual prices of the countries it meets to the client's.
  private async offersFor(client: OfferSignals, area: Area, hidden: string[]) {
    const hairdressers = new Map<string, Set<string>>();
    const countries = new Set(client.history.map(({ countryCode }) => countryCode));
    let offers: OfferRow[] = [];
    for await (const batch of offersIn(this.db, { area, now: client.now, hidden })) {
      const bookable = await this.schedules.thatFit(this.db, batch);
      const unpriced = bookable.filter(({ countryCode }) => !countries.has(countryCode));
      for (const [key, price] of await this.usualPrices(unpriced)) {
        client.usualPrices.set(key, price);
      }
      for (const { countryCode, hairstyleId, hairdresserId } of bookable) {
        countries.add(countryCode);
        const ids = hairdressers.get(hairstyleId) ?? new Set();
        hairdressers.set(hairstyleId, ids.add(hairdresserId));
      }
      offers = bestOffers([...offers, ...bookable], client).map(({ offer }) => offer);
    }
    return { offers, hairdressers };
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

  private toItem(item: Recommendation<OfferRow>, hairdresserCount: number, images: string[]) {
    const { offer, reasons, basedOn, bookedBefore } = item;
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
