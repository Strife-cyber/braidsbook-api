import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, gte, inArray, isNull, or, type SQL, sql } from 'drizzle-orm';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { type Currency, moneySchema } from '../common/money/money.js';
import { makePage, type PaginationQuery } from '../common/pagination/pagination.js';
import { contains } from '../db/contains.js';
import { DB, type Db } from '../db/db.module.js';
import {
  countries,
  files,
  hairdresserFavorites,
  hairdressers,
  places,
  salonMembers,
  salons,
  userProfiles,
  users,
} from '../db/schema/index.js';
import { distanceKm, placeColumns, placeFilters } from '../geography/place.queries.js';
import {
  type HairdresserPageDto,
  type HairdresserProfileDto,
  type ListHairdressersDto,
  listHairdressersSchema,
  type OfferedServiceDetailDto,
} from './hairdresser.contracts.js';
import {
  completedReservations,
  hairdresserRating,
  hasHours,
  hasPaidPlan,
  isActiveUser,
  offersService,
  worksOn,
  worksSomewhere,
} from './hairdresser.queries.js';
import { OfferedServiceService } from './offered-service.service.js';
import { WeeklyHoursService } from './weekly-hours.service.js';

const SERVICES_IN_LIST = 5;

const summaryColumns = {
  id: hairdressers.userId,
  firstName: userProfiles.firstName,
  lastName: userProfiles.lastName,
  avatarKey: files.storageKey,
  serviceMode: hairdressers.serviceMode,
  travelFee: hairdressers.travelFee,
  currency: countries.currencyCode,
  place: placeColumns,
  ratingAverage: hairdresserRating.average,
  ratingCount: hairdresserRating.count,
  completedReservations,
  joinedAt: users.createdAt,
  salonId: salons.id,
  salonName: salons.name,
  bio: hairdressers.bio,
  language: userProfiles.language,
  calendarId: hairdressers.calendarId,
};

const currencyOf = (row: { currency: string }): Currency =>
  moneySchema.shape.currency.parse(row.currency);

type HairdresserRow = Awaited<ReturnType<HairdresserService['visibleRow']>>;

@Injectable()
export class HairdresserService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly fileUrls: FileUrls,
    private readonly services: OfferedServiceService,
    private readonly hours: WeeklyHoursService,
  ) {}

  list(query: ListHairdressersDto): Promise<HairdresserPageDto> {
    return this.page(this.listFilter(query), this.order(query), query, query);
  }

  // As many as `list` finds around that point.
  async countAround(point: { latitude: number; longitude: number; radiusKm: number }) {
    const { latitude, longitude, radiusKm } = point;
    const where = this.listFilter(listHairdressersSchema.parse({ latitude, longitude, radiusKm }));
    const [counted] = await this.db
      .select({ total: count() })
      .from(this.rows().where(where).as('matches'));
    return counted?.total ?? 0;
  }

  // By name. Someone who can no longer be shown is left out, and comes back if that changes.
  favoritesOf(userId: string, pagination: PaginationQuery): Promise<HairdresserPageDto> {
    const saved = this.db
      .select({ id: hairdresserFavorites.hairdresserId })
      .from(hairdresserFavorites)
      .where(eq(hairdresserFavorites.userId, userId));
    const where = and(
      inArray(hairdressers.userId, saved),
      isActiveUser(this.clock.now()),
      worksSomewhere,
    );
    const order = [
      asc(userProfiles.firstName),
      asc(userProfiles.lastName),
      asc(hairdressers.userId),
    ];
    return this.page(where, order, pagination);
  }

  private async page(
    where: SQL | undefined,
    order: SQL[],
    pagination: PaginationQuery,
    search?: ListHairdressersDto,
  ): Promise<HairdresserPageDto> {
    const [rows, [counted]] = await Promise.all([
      this.rows(search)
        .where(where)
        .orderBy(...order)
        .offset(pagination.offset)
        .limit(pagination.limit),
      this.db.select({ total: count() }).from(this.rows().where(where).as('matches')),
    ]);
    const offered = await this.services.byHairdresser(
      new Map(rows.map((row) => [row.id, currencyOf(row)])),
      { hairstyleId: search?.hairstyleId },
    );
    const items = rows.map((row) => {
      const services = offered.get(row.id) ?? [];
      return {
        ...this.toSummary(row),
        distanceKm: row.distanceKm,
        hasPaidPlan: row.hasPaidPlan,
        serviceCount: services.length,
        services: services.slice(0, SERVICES_IN_LIST),
      };
    });
    return makePage(items, counted?.total ?? 0, pagination);
  }

  async profile(hairdresserId: string): Promise<HairdresserProfileDto> {
    const row = await this.visibleRow(hairdresserId);
    const [offered, weeklyHours] = await Promise.all([
      this.services.byHairdresser(new Map([[row.id, currencyOf(row)]])),
      this.hours.of(row.calendarId),
    ]);
    const services = offered.get(row.id) ?? [];
    return {
      ...this.toSummary(row),
      bio: row.bio,
      language: row.language,
      services,
      weeklyHours,
      bookable: row.hasHours && services.length > 0,
    };
  }

  async service(hairdresserId: string, serviceId: string): Promise<OfferedServiceDetailDto> {
    const row = await this.visibleRow(hairdresserId);
    const service = await this.services.one(hairdresserId, currencyOf(row), serviceId);
    return { ...service, hairdresserId };
  }

  // For the other pages of a profile (gallery, reviews): 404 unless the profile is visible.
  async requireVisible(hairdresserId: string): Promise<void> {
    await this.visibleRow(hairdresserId);
  }

  // Salon staff receive clients at the salon, so its place replaces their own.
  private rows(near?: ListHairdressersDto) {
    return this.db
      .select({
        ...summaryColumns,
        hasHours: hasHours(this.today()),
        hasPaidPlan: hasPaidPlan(hairdressers.userId),
        distanceKm: distanceKm(near),
      })
      .from(hairdressers)
      .innerJoin(users, eq(users.id, hairdressers.userId))
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
      .leftJoin(
        salonMembers,
        and(eq(salonMembers.hairdresserId, users.id), eq(salonMembers.status, 'active')),
      )
      .leftJoin(salons, and(eq(salons.id, salonMembers.salonId), eq(salons.status, 'active')))
      .innerJoin(places, eq(places.id, sql`coalesce(${salons.placeId}, ${hairdressers.placeId})`))
      .innerJoin(countries, eq(countries.code, places.countryCode));
  }

  private async visibleRow(hairdresserId: string) {
    const [row] = await this.rows().where(
      and(eq(hairdressers.userId, hairdresserId), isActiveUser(this.clock.now()), worksSomewhere),
    );
    if (!row) throw new AppError('common.not_found');
    return row;
  }

  private listFilter(query: ListHairdressersDto): SQL | undefined {
    const fullName = sql`${userProfiles.firstName} || ' ' || ${userProfiles.lastName}`;
    return and(
      isActiveUser(this.clock.now()),
      worksSomewhere,
      query.salonId ? eq(salons.id, query.salonId) : undefined,
      query.salonId || query.includeSalonStaff ? undefined : isNull(salonMembers.hairdresserId),
      ...placeFilters(query),
      query.mode
        ? or(eq(hairdressers.serviceMode, query.mode), eq(hairdressers.serviceMode, 'both'))
        : undefined,
      query.minRating ? gte(hairdresserRating.average, query.minRating) : undefined,
      query.availableOn ? worksOn(query.availableOn, this.today()) : undefined,
      query.hairstyleId ? offersService(this.db, query.hairstyleId) : undefined,
      // Browsing shows only people who can be booked; a search by name finds anyone.
      query.search
        ? contains(fullName, query.search)
        : and(offersService(this.db), hasHours(this.today())),
    );
  }

  private order(query: ListHairdressersDto): SQL[] {
    const byBookings = desc(completedReservations);
    const orders: Record<ListHairdressersDto['sort'], SQL[]> = {
      recommended: [desc(hasPaidPlan(hairdressers.userId)), byBookings],
      distance: [asc(distanceKm(query))],
      rating: [sql`${hairdresserRating.average} DESC NULLS LAST`, desc(hairdresserRating.count)],
      popular: [byBookings],
      newest: [desc(users.createdAt)],
    };
    return [...orders[query.sort], asc(hairdressers.userId)];
  }

  private toSummary(row: HairdresserRow) {
    return {
      id: row.id,
      firstName: row.firstName,
      lastName: row.lastName,
      avatarUrl: row.avatarKey ? this.fileUrls.publicUrl(row.avatarKey) : null,
      serviceMode: row.serviceMode,
      travelFee: { amount: row.travelFee, currency: currencyOf(row) },
      place: row.place,
      rating: { average: row.ratingAverage, count: row.ratingCount },
      completedReservations: row.completedReservations,
      joinedAt: row.joinedAt.toISOString(),
      salon: row.salonId && row.salonName ? { id: row.salonId, name: row.salonName } : null,
    };
  }

  private today(): string {
    return this.clock.now().toISOString().slice(0, 10);
  }
}
