import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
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
import { isActiveUser, offeredServices, worksSomewhere } from './hairdresser.queries.js';

type OfferSearch = {
  hairstyleId: string;
  hairdresserId?: string | undefined;
  salonId?: string | undefined;
};

export type BookableOffer = Awaited<ReturnType<OfferService['find']>>[number];

// Who can be booked for a hairstyle, and on what terms. Says nothing about free time.
@Injectable()
export class OfferService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  find(search: OfferSearch) {
    const offered = offeredServices(this.db);
    return this.db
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
          search.salonId ? eq(salons.id, search.salonId) : undefined,
          isActiveUser(this.clock.now()),
          worksSomewhere,
        ),
      )
      .orderBy(asc(hairdressers.userId));
  }
}
