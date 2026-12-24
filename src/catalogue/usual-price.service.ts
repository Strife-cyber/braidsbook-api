import { Inject, Injectable } from '@nestjs/common';
import { and, between, type Column, eq, sql } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import { Clock } from '../common/clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import {
  countries,
  hairdresserServices,
  hairdressers,
  hairstyles,
  places,
  salonServices,
  salons,
  users,
} from '../db/schema/index.js';
import { isActiveUser, ownServiceIsOffered } from '../professionals/hairdresser.queries.js';
import { type UsualPriceListDto, usualPriceListSchema } from './hairstyle.contracts.js';

// 5.00 in dollars and euros, 500 in francs.
const PRICE_STEP = 500;
const MINUTES_STEP = 15;
// Above a million dollars it is a typing mistake; below 1 it is a gift.
const isPrice = (price: Column) => between(price, 1, 100_000_000);

@Injectable()
export class UsualPriceService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  // The median: one very high price does not move it.
  async list(countryCode: string): Promise<UsualPriceListDto> {
    const offers = this.offers(countryCode).as('offers');
    const typical = (column: typeof offers.price | typeof offers.durationMinutes, step: number) =>
      sql`greatest(${step}::int, round((percentile_cont(0.5) WITHIN GROUP (ORDER BY ${column}))::numeric
        / ${step}::int) * ${step}::int)`.mapWith(Number);
    const rows = await this.db
      .select({
        hairstyleId: offers.hairstyleId,
        amount: typical(offers.price, PRICE_STEP),
        currency: countries.currencyCode,
        durationMinutes: typical(offers.durationMinutes, MINUTES_STEP),
      })
      .from(offers)
      .innerJoin(hairstyles, eq(hairstyles.id, offers.hairstyleId))
      .innerJoin(countries, eq(countries.code, countryCode))
      .where(eq(hairstyles.isOfficial, true))
      .groupBy(offers.hairstyleId, countries.currencyCode);
    return usualPriceListSchema.parse(
      rows.map(({ amount, currency, ...row }) => ({ ...row, price: { amount, currency } })),
    );
  }

  // Only of professionals clients can still find.
  private offers(countryCode: string) {
    const isActive = isActiveUser(this.clock.now());
    const own = this.db
      .select({
        hairstyleId: hairdresserServices.hairstyleId,
        price: hairdresserServices.price,
        durationMinutes: hairdresserServices.durationMinutes,
      })
      .from(hairdresserServices)
      .innerJoin(hairdressers, eq(hairdressers.userId, hairdresserServices.hairdresserId))
      .innerJoin(users, eq(users.id, hairdressers.userId))
      .innerJoin(places, eq(places.id, hairdressers.placeId))
      .where(
        and(
          isActive,
          ownServiceIsOffered,
          eq(places.countryCode, countryCode),
          isPrice(hairdresserServices.price),
        ),
      );
    const inSalons = this.db
      .select({
        hairstyleId: salonServices.hairstyleId,
        price: salonServices.price,
        durationMinutes: salonServices.durationMinutes,
      })
      .from(salonServices)
      .innerJoin(salons, eq(salons.id, salonServices.salonId))
      .innerJoin(users, eq(users.id, salons.ownerId))
      .innerJoin(places, eq(places.id, salons.placeId))
      .where(
        and(
          isActive,
          eq(salons.status, 'active'),
          eq(places.countryCode, countryCode),
          isPrice(salonServices.price),
        ),
      );
    return unionAll(own, inSalons);
  }
}
