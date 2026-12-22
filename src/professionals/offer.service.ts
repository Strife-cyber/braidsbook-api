import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Clock } from '../common/clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import {
  countries,
  hairdressers,
  places,
  salonMembers,
  salons,
  users,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { isActiveUser, offeredServices, worksSomewhere } from './hairdresser.queries.js';

type OfferSearch = {
  hairstyleId: string;
  hairdresserId?: string | undefined;
  hairdresserIds?: string[] | undefined;
  salonId?: string | undefined;
  independentOnly?: boolean;
  // Measures from this place, nearest first; without a radius nobody is left out.
  around?: { placeId: string; radiusKm?: number | undefined };
};

export type BookableOffer = Awaited<ReturnType<OfferService['find']>>[number];

// Who can be booked for a hairstyle, and on what terms. Says nothing about free time.
const origin = alias(places, 'origin');
const originCountry = alias(countries, 'origin_country');

@Injectable()
export class OfferService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  find(search: OfferSearch, db: Db | Tx = this.db) {
    const offered = offeredServices(this.db);
    const { around } = search;
    const meters = around
      ? sql`ST_Distance(${places.location}, ${this.db
          .select({ location: origin.location })
          .from(origin)
          .where(eq(origin.id, around.placeId))})`
      : undefined;
    return db
      .select({
        hairdresserId: hairdressers.userId,
        price: offered.price,
        durationMinutes: offered.durationMinutes,
        serviceMode: hairdressers.serviceMode,
        travelFee: hairdressers.travelFee,
        calendarId: hairdressers.calendarId,
        salonId: salons.id,
        planOwnerId: sql<string>`coalesce(${salons.ownerId}, ${hairdressers.userId})`,
        salonCalendarId: salons.calendarId,
        placeId: places.id,
        timezone: places.timezone,
        currency: countries.currencyCode,
        distanceKm: meters
          ? sql<number | null>`round((${meters} / 1000)::numeric, 1)::float8`
          : sql<number | null>`NULL::float8`,
        sameCurrency: around
          ? sql<boolean>`${countries.currencyCode} = ${this.db
              .select({ code: originCountry.currencyCode })
              .from(origin)
              .innerJoin(originCountry, eq(originCountry.code, origin.countryCode))
              .where(eq(origin.id, around.placeId))}`
          : sql<boolean>`true`,
      })
      .from(hairdressers)
      .innerJoin(users, eq(users.id, hairdressers.userId))
      .innerJoin(offered, eq(offered.hairdresserId, hairdressers.userId))
      .leftJoin(
        salonMembers,
        and(eq(salonMembers.hairdresserId, users.id), eq(salonMembers.status, 'active')),
      )
      .leftJoin(salons, and(eq(salons.id, salonMembers.salonId), eq(salons.status, 'active')))
      .innerJoin(places, eq(places.id, sql`coalesce(${salons.placeId}, ${hairdressers.placeId})`))
      .innerJoin(countries, eq(countries.code, places.countryCode))
      .where(
        and(
          eq(offered.hairstyleId, search.hairstyleId),
          search.hairdresserId ? eq(hairdressers.userId, search.hairdresserId) : undefined,
          search.hairdresserIds ? inArray(hairdressers.userId, search.hairdresserIds) : undefined,
          search.salonId ? eq(salons.id, search.salonId) : undefined,
          search.independentOnly ? isNull(salonMembers.hairdresserId) : undefined,
          meters && around?.radiusKm ? sql`${meters} <= ${around.radiusKm * 1000}` : undefined,
          isActiveUser(this.clock.now()),
          worksSomewhere,
        ),
      )
      .orderBy(...(meters ? [asc(meters)] : []), asc(hairdressers.userId));
  }
}
