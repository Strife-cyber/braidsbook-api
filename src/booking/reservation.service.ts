import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, gte, inArray, lt, type SQL } from 'drizzle-orm';
import type { CurrentUserData } from '../auth/auth.decorators.js';
import { AppError } from '../common/errors/app-error.js';
import { makePage } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import { reservations } from '../db/schema/index.js';
import type {
  ListAllReservationsDto,
  ListReservationsDto,
  ListSalonReservationsDto,
  Reservation,
  ReservationPageDto,
} from './reservation.contracts.js';
import { requireOwnSalon, visibleTo } from './reservation-access.js';
import { ReservationReader } from './reservation-reader.service.js';

@Injectable()
export class ReservationService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly reader: ReservationReader,
  ) {}

  list(user: CurrentUserData, query: ListReservationsDto): Promise<ReservationPageDto> {
    return this.page(visibleTo(this.db, user), query);
  }

  async ofSalon(
    ownerId: string,
    salonId: string,
    query: ListSalonReservationsDto,
  ): Promise<ReservationPageDto> {
    await requireOwnSalon(this.db, ownerId, salonId);
    return this.listAll({ ...query, salonId });
  }

  // Whoever they belong to: callers check first who may see them.
  listAll(query: ListAllReservationsDto): Promise<ReservationPageDto> {
    const where = and(
      query.salonId ? eq(reservations.salonId, query.salonId) : undefined,
      query.hairdresserId ? eq(reservations.hairdresserId, query.hairdresserId) : undefined,
      query.clientId ? eq(reservations.clientId, query.clientId) : undefined,
    );
    return this.page(where, query);
  }

  any(reservationId: string): Promise<Reservation> {
    return this.reader.one(reservationId);
  }

  // Someone else's reservation answers like one that does not exist.
  async one(user: CurrentUserData, reservationId: string): Promise<Reservation> {
    const [row] = await this.reader.rows(
      and(eq(reservations.id, reservationId), visibleTo(this.db, user)),
    );
    const [found] = await this.reader.present(row ? [row] : []);
    if (!found) throw new AppError('common.not_found');
    return found;
  }

  private async page(
    scope: SQL | undefined,
    query: ListReservationsDto,
  ): Promise<ReservationPageDto> {
    const where = and(
      scope,
      query.status ? inArray(reservations.status, query.status) : undefined,
      query.from ? gte(reservations.startsAt, new Date(query.from)) : undefined,
      query.to ? lt(reservations.startsAt, new Date(query.to)) : undefined,
    );
    const direction = query.order === 'asc' ? asc : desc;
    const [rows, [counted]] = await Promise.all([
      this.reader
        .rows(where)
        .orderBy(direction(reservations.startsAt), direction(reservations.id))
        .offset(query.offset)
        .limit(query.limit),
      this.db.select({ total: count() }).from(reservations).where(where),
    ]);
    return makePage(await this.reader.present(rows), counted?.total ?? 0, query);
  }
}
