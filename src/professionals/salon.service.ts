import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, exists, gte, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { type Currency, moneySchema } from '../common/money/money.js';
import { makePage } from '../common/pagination/pagination.js';
import { contains } from '../db/contains.js';
import { DB, type Db } from '../db/db.module.js';
import {
  countries,
  files,
  places,
  reservations,
  reviews,
  salonServices,
  salons,
  users,
} from '../db/schema/index.js';
import { distanceKm, placeColumns, placeFilters } from '../geography/place.queries.js';
import { isActiveUser } from './hairdresser.queries.js';
import type {
  ListSalonsDto,
  SalonPageDto,
  SalonProfileDto,
  SalonServiceItem,
} from './salon.contracts.js';
import { SalonCatalogueService } from './salon-catalogue.service.js';
import { WeeklyHoursService } from './weekly-hours.service.js';

const SERVICES_IN_LIST = 5;
const logo = alias(files, 'logo');
const cover = alias(files, 'cover');

const salonRating = {
  average: sql<number | null>`(SELECT round(avg(r.rating), 1)::float8 FROM ${reviews} r
    JOIN ${reservations} b ON b.id = r.reservation_id WHERE b.salon_id = ${salons.id})`,
  count: sql<number>`(SELECT count(*)::int FROM ${reviews} r
    JOIN ${reservations} b ON b.id = r.reservation_id WHERE b.salon_id = ${salons.id})`,
};

type SalonRow = Awaited<ReturnType<SalonService['visibleRow']>>;

const currencyOf = (row: { currency: string }): Currency =>
  moneySchema.shape.currency.parse(row.currency);

@Injectable()
export class SalonService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly fileUrls: FileUrls,
    private readonly catalogue: SalonCatalogueService,
    private readonly hours: WeeklyHoursService,
  ) {}

  async list(query: ListSalonsDto): Promise<SalonPageDto> {
    const where = this.listFilter(query);
    const [rows, [counted]] = await Promise.all([
      this.rows(query)
        .where(where)
        .orderBy(...this.order(query))
        .offset(query.offset)
        .limit(query.limit),
      this.db.select({ total: count() }).from(this.rows().where(where).as('matches')),
    ]);
    const offered = await this.catalogue.servicesOf(
      new Map(rows.map((row) => [row.id, currencyOf(row)])),
      query.hairstyleId,
    );
    const items = rows.map((row) => {
      const services = offered.get(row.id) ?? [];
      return {
        ...this.toSummary(row),
        distanceKm: row.distanceKm,
        serviceCount: services.length,
        services: services.slice(0, SERVICES_IN_LIST),
      };
    });
    return makePage(items, counted?.total ?? 0, query);
  }

  async profile(salonId: string): Promise<SalonProfileDto> {
    const row = await this.visibleRow(salonId);
    const [services, openingHours] = await Promise.all([
      this.catalogue.servicesWithStaff(salonId, currencyOf(row)),
      this.hours.of(row.calendarId),
    ]);
    return {
      ...this.toSummary(row),
      description: row.description,
      phone: row.phone,
      email: row.email,
      openingHours,
      hairdressers: await this.catalogue.team(salonId, services),
      services,
    };
  }

  async services(salonId: string): Promise<SalonServiceItem[]> {
    const row = await this.visibleRow(salonId);
    return this.catalogue.servicesWithStaff(salonId, currencyOf(row));
  }

  // For the other pages of a salon (gallery, reviews): 404 unless the salon is visible.
  async requireVisible(salonId: string): Promise<void> {
    await this.visibleRow(salonId);
  }

  async timezoneOf(salonId: string): Promise<string> {
    return (await this.visibleRow(salonId)).place.timezone;
  }

  private rows(near?: ListSalonsDto) {
    return this.db
      .select({
        id: salons.id,
        name: salons.name,
        description: salons.description,
        phone: salons.phone,
        email: salons.email,
        calendarId: salons.calendarId,
        logoKey: logo.storageKey,
        coverKey: cover.storageKey,
        currency: countries.currencyCode,
        place: placeColumns,
        distanceKm: distanceKm(near),
        ratingAverage: salonRating.average,
        ratingCount: salonRating.count,
      })
      .from(salons)
      .innerJoin(users, eq(users.id, salons.ownerId))
      .innerJoin(places, eq(places.id, salons.placeId))
      .innerJoin(countries, eq(countries.code, places.countryCode))
      .leftJoin(logo, eq(logo.id, salons.logoFileId))
      .leftJoin(cover, eq(cover.id, salons.coverFileId));
  }

  // Open for business, with an owner who may still use the app.
  private isVisible(): SQL | undefined {
    return and(eq(salons.status, 'active'), isActiveUser(this.clock.now()));
  }

  private async visibleRow(salonId: string) {
    const [row] = await this.rows().where(and(eq(salons.id, salonId), this.isVisible()));
    if (!row) throw new AppError('common.not_found');
    return row;
  }

  private listFilter(query: ListSalonsDto): SQL | undefined {
    const offersHairstyle = (hairstyleId: string) =>
      exists(
        this.db
          .select({ one: sql`1` })
          .from(salonServices)
          .where(
            and(eq(salonServices.salonId, salons.id), eq(salonServices.hairstyleId, hairstyleId)),
          ),
      );
    return and(
      this.isVisible(),
      ...placeFilters(query),
      query.search ? contains(salons.name, query.search) : undefined,
      query.hairstyleId ? offersHairstyle(query.hairstyleId) : undefined,
      query.minRating ? gte(salonRating.average, query.minRating) : undefined,
    );
  }

  private order(query: ListSalonsDto): SQL[] {
    const orders: Record<ListSalonsDto['sort'], SQL[]> = {
      rating: [sql`${salonRating.average} DESC NULLS LAST`, desc(salonRating.count)],
      distance: [asc(distanceKm(query))],
      newest: [desc(salons.createdAt)],
      name: [asc(salons.name)],
    };
    return [...orders[query.sort], asc(salons.id)];
  }

  private toSummary(row: SalonRow) {
    return {
      id: row.id,
      name: row.name,
      logoUrl: row.logoKey ? this.fileUrls.publicUrl(row.logoKey) : null,
      coverUrl: row.coverKey ? this.fileUrls.publicUrl(row.coverKey) : null,
      place: row.place,
      rating: { average: row.ratingAverage, count: row.ratingCount },
    };
  }
}
