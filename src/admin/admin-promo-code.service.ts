import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, or, type SQL, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { moneySchema } from '../common/money/money.js';
import { makePage, type PaginationQuery } from '../common/pagination/pagination.js';
import { contains } from '../db/contains.js';
import { DB, type Db } from '../db/db.module.js';
import {
  countries,
  places,
  promoCodeRedemptions,
  promoCodes,
  reservations,
  salons,
  userProfiles,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { discountColumns, presentDiscount } from '../marketing/discount-terms.js';
import type {
  AdminPromoCodeDto,
  AdminPromoCodePageDto,
  CreatePromoCodeDto,
  ListPromoCodesDto,
  PromoCodeUsePageDto,
  UpdatePromoCodeDto,
} from './admin-offer.contracts.js';
import { AuditService } from './audit.service.js';

@Injectable()
export class AdminPromoCodeService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly audit: AuditService,
  ) {}

  // Latest start first.
  async list({
    search,
    active,
    salonId,
    ...page
  }: ListPromoCodesDto): Promise<AdminPromoCodePageDto> {
    const where = and(
      search ? or(contains(promoCodes.code, search), contains(promoCodes.name, search)) : undefined,
      active === undefined ? undefined : eq(promoCodes.active, active),
      salonId ? eq(promoCodes.salonId, salonId) : undefined,
    );
    const [items, [counted]] = await Promise.all([
      this.read(where, page),
      this.db.select({ total: count() }).from(promoCodes).where(where),
    ]);
    return makePage(items, counted?.total ?? 0, page);
  }

  async one(id: string): Promise<AdminPromoCodeDto> {
    const [found] = await this.read(eq(promoCodes.id, id), { offset: 0, limit: 1 });
    if (!found) throw new AppError('common.not_found');
    return found;
  }

  // Latest booking first.
  async uses(id: string, page: PaginationQuery): Promise<PromoCodeUsePageDto> {
    const { uses } = await this.one(id);
    const rows = await this.db
      .select({
        reservationId: reservations.id,
        client: {
          id: userProfiles.userId,
          firstName: userProfiles.firstName,
          lastName: userProfiles.lastName,
        },
        amount: promoCodeRedemptions.amount,
        currency: countries.currencyCode,
        bookedAt: reservations.createdAt,
      })
      .from(promoCodeRedemptions)
      .innerJoin(reservations, eq(reservations.id, promoCodeRedemptions.reservationId))
      .innerJoin(userProfiles, eq(userProfiles.userId, reservations.clientId))
      .innerJoin(places, eq(places.id, reservations.placeId))
      .innerJoin(countries, eq(countries.code, places.countryCode))
      .where(eq(promoCodeRedemptions.promoCodeId, id))
      .orderBy(desc(reservations.createdAt), desc(reservations.id))
      .offset(page.offset)
      .limit(page.limit);
    const items = rows.map(({ amount, currency, bookedAt, ...use }) => ({
      ...use,
      discount: moneySchema.parse({ amount, currency }),
      bookedAt: bookedAt.toISOString(),
    }));
    return makePage(items, uses, page);
  }

  async create(actorId: string, { code, ...input }: CreatePromoCodeDto) {
    const id = uuidv7();
    await this.db.transaction(async (tx) => {
      const values = await this.columns(tx, input, this.clock.now());
      const saved = await tx
        .insert(promoCodes)
        .values({ id, code, ...values })
        .onConflictDoNothing({ target: promoCodes.code })
        .returning({ id: promoCodes.id });
      if (saved.length === 0) throw new AppError('promo_code.exists');
      await this.record(tx, actorId, id, 'created', { code, ...input });
    });
    return this.one(id);
  }

  // Bookings already made keep the discount they got.
  async update(actorId: string, id: string, input: UpdatePromoCodeDto) {
    await this.db.transaction(async (tx) => {
      const { validFrom } = await this.lock(tx, id);
      const values = await this.columns(tx, input, validFrom);
      await tx.update(promoCodes).set(values).where(eq(promoCodes.id, id));
      await this.record(tx, actorId, id, 'changed', input);
    });
    return this.one(id);
  }

  // A used code stays, for the bookings that had it; it can be switched off.
  async remove(actorId: string, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const { code } = await this.lock(tx, id);
      const used = await tx
        .select({ id: promoCodeRedemptions.reservationId })
        .from(promoCodeRedemptions)
        .where(eq(promoCodeRedemptions.promoCodeId, id))
        .limit(1);
      if (used.length > 0) throw new AppError('promo_code.in_use');
      await tx.delete(promoCodes).where(eq(promoCodes.id, id));
      await this.record(tx, actorId, id, 'deleted', { code });
    });
  }

  // Bookings lock the code too, so it cannot be used while it changes.
  private async lock(tx: Tx, id: string) {
    const [code] = await tx.select().from(promoCodes).where(eq(promoCodes.id, id)).for('update');
    if (!code) throw new AppError('common.not_found');
    return code;
  }

  private async columns(tx: Tx, input: UpdatePromoCodeDto, defaultStart: Date) {
    if (input.salonId) {
      const [salon] = await tx
        .select({ id: salons.id })
        .from(salons)
        .where(eq(salons.id, input.salonId));
      if (!salon) throw new AppError('common.not_found');
    }
    const validFrom = input.validFrom ? new Date(input.validFrom) : defaultStart;
    const validUntil = input.validUntil ? new Date(input.validUntil) : null;
    if (validUntil && validUntil <= validFrom) {
      throw new AppError('common.validation_failed', { field: 'validUntil' });
    }
    return {
      name: input.name,
      ...discountColumns(input),
      salonId: input.salonId,
      maxUses: input.maxUses,
      validFrom,
      validUntil,
      active: input.active,
    };
  }

  private async read(where: SQL | undefined, page: PaginationQuery): Promise<AdminPromoCodeDto[]> {
    const uses = this.db
      .select({ total: count() })
      .from(promoCodeRedemptions)
      .where(eq(promoCodeRedemptions.promoCodeId, promoCodes.id));
    const rows = await this.db
      .select({
        promo: promoCodes,
        salon: { id: salons.id, name: salons.name },
        uses: sql<number>`(${uses})::int`,
      })
      .from(promoCodes)
      .leftJoin(salons, eq(salons.id, promoCodes.salonId))
      .where(where)
      .orderBy(desc(promoCodes.validFrom), desc(promoCodes.id))
      .offset(page.offset)
      .limit(page.limit);
    return rows.map(({ promo, salon, uses: used }) => ({
      id: promo.id,
      code: promo.code,
      name: promo.name,
      ...presentDiscount(promo),
      salon,
      maxUses: promo.maxUses,
      uses: used,
      validFrom: promo.validFrom.toISOString(),
      validUntil: promo.validUntil?.toISOString() ?? null,
      active: promo.active,
    }));
  }

  private record(tx: Tx, actorId: string, id: string, what: string, details: object) {
    return this.audit.record(tx, {
      actorId,
      action: `promo_code.${what}`,
      entityType: 'promo_code',
      entityId: id,
      details,
    });
  }
}
