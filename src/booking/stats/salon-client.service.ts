import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, ne, or, type SQL, sql } from 'drizzle-orm';
import { Clock } from '../../common/clock/clock.js';
import { AppError } from '../../common/errors/app-error.js';
import { FileUrls } from '../../common/files/file-urls.js';
import { makePage, type PaginationQuery } from '../../common/pagination/pagination.js';
import { contains } from '../../db/contains.js';
import { DB, type Db } from '../../db/db.module.js';
import { files, reservations, userProfiles, users } from '../../db/schema/index.js';
import { requireOwnSalon } from '../reservation-access.js';
import type {
  SalonClient,
  SalonClientDetailDto,
  SalonClientPageDto,
  SalonClientQueryDto,
} from './salon-client.contracts.js';
import { favoritesOf, figuresPerClient } from './salon-client.queries.js';
import { settingOf } from './salon-stats.queries.js';

type Figures = ReturnType<typeof figuresPerClient>;

// The clients of a salon are read from its bookings; nothing about them is stored.
@Injectable()
export class SalonClientService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly fileUrls: FileUrls,
  ) {}

  async list(
    ownerId: string,
    salonId: string,
    { search, sort, ...page }: SalonClientQueryDto,
  ): Promise<SalonClientPageDto> {
    const { figures, currency } = await this.open(
      ownerId,
      salonId,
      eq(reservations.salonId, salonId),
    );
    const name = sql`${userProfiles.firstName} || ' ' || ${userProfiles.lastName}`;
    const where = and(
      ne(users.status, 'deleted'),
      search ? or(contains(name, search), contains(userProfiles.phone, search)) : undefined,
    );
    const column = {
      lastVisit: figures.lastVisitAt,
      visits: figures.visits,
      totalSpent: figures.totalSpent,
    }[sort];
    const [items, [counted]] = await Promise.all([
      this.read(figures, currency, where, sql`${column} DESC NULLS LAST`, page),
      this.db
        .select({ total: count() })
        .from(figures)
        .innerJoin(users, eq(users.id, figures.clientId))
        .innerJoin(userProfiles, eq(userProfiles.userId, figures.clientId))
        .where(where),
    ]);
    return makePage(items, counted?.total ?? 0, page);
  }

  // Someone who never booked here answers like someone who does not exist.
  async one(ownerId: string, salonId: string, clientId: string): Promise<SalonClientDetailDto> {
    const scope = sql`${and(eq(reservations.salonId, salonId), eq(reservations.clientId, clientId))}`;
    const { figures, currency, now } = await this.open(ownerId, salonId, scope);
    const [client] = await this.read(
      figures,
      currency,
      ne(users.status, 'deleted'),
      sql`${figures.lastVisitAt}`,
      { offset: 0, limit: 1 },
    );
    if (!client) throw new AppError('common.not_found');
    return { ...client, ...(await favoritesOf(this.db, scope, now)) };
  }

  private async open(ownerId: string, salonId: string, scope: SQL) {
    await requireOwnSalon(this.db, ownerId, salonId);
    const setting = await settingOf(this.db, salonId);
    if (!setting) throw new AppError('common.not_found');
    const now = this.clock.now();
    const figures = figuresPerClient(this.db, scope, { ...setting, now });
    return { figures, currency: setting.currency, now };
  }

  private async read(
    figures: Figures,
    currency: SalonClient['totalSpent']['currency'],
    where: SQL | undefined,
    order: SQL,
    page: PaginationQuery,
  ): Promise<SalonClient[]> {
    const rows = await this.db
      .select({
        id: userProfiles.userId,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
        phone: userProfiles.phone,
        avatarKey: files.storageKey,
        visits: figures.visits,
        totalSpent: figures.totalSpent,
        firstVisitAt: figures.firstVisitAt,
        lastVisitAt: figures.lastVisitAt,
        cancellations: figures.cancellations,
        noShows: figures.noShows,
      })
      .from(figures)
      .innerJoin(users, eq(users.id, figures.clientId))
      .innerJoin(userProfiles, eq(userProfiles.userId, figures.clientId))
      .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
      .where(where)
      .orderBy(order, desc(userProfiles.userId))
      .offset(page.offset)
      .limit(page.limit);
    return rows.map(({ avatarKey, totalSpent, firstVisitAt, lastVisitAt, ...client }) => ({
      ...client,
      avatarUrl: avatarKey && this.fileUrls.publicUrl(avatarKey),
      totalSpent: { amount: totalSpent, currency },
      firstVisitAt: toIso(firstVisitAt),
      lastVisitAt: toIso(lastVisitAt),
    }));
  }
}

// The driver gives computed instants as text.
const toIso = (instant: string | null) => instant && new Date(instant).toISOString();
