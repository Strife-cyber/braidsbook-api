import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { HairstyleService } from '../catalogue/hairstyle.service.js';
import { AppError } from '../common/errors/app-error.js';
import type { Currency } from '../common/money/money.js';
import { DB, type Db } from '../db/db.module.js';
import { hairstyles } from '../db/schema/index.js';
import type { OfferedService } from './hairdresser.contracts.js';
import { offeredServices } from './hairdresser.queries.js';

type OfferFilter = { hairstyleId?: string | undefined; serviceId?: string | undefined };

@Injectable()
export class OfferedServiceService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly hairstyles: HairstyleService,
  ) {}

  // Services by hairdresser, sorted by name. Prices use the currency of where each one works.
  async byHairdresser(
    currencies: Map<string, Currency>,
    filter: OfferFilter = {},
  ): Promise<Map<string, (OfferedService & { description: string })[]>> {
    const result = new Map<string, (OfferedService & { description: string })[]>();
    if (currencies.size === 0) return result;
    const offered = offeredServices(this.db);
    const rows = await this.db
      .select({
        id: offered.id,
        hairdresserId: offered.hairdresserId,
        hairstyleId: offered.hairstyleId,
        price: offered.price,
        durationMinutes: offered.durationMinutes,
        name: hairstyles.name,
        description: hairstyles.description,
      })
      .from(offered)
      .innerJoin(hairstyles, eq(hairstyles.id, offered.hairstyleId))
      .where(
        and(
          inArray(offered.hairdresserId, [...currencies.keys()]),
          filter.hairstyleId ? eq(offered.hairstyleId, filter.hairstyleId) : undefined,
          filter.serviceId ? eq(offered.id, filter.serviceId) : undefined,
        ),
      )
      .orderBy(asc(hairstyles.name), asc(offered.id));
    const images = await this.hairstyles.imagesOf([...new Set(rows.map((r) => r.hairstyleId))]);
    for (const { hairdresserId, price, ...row } of rows) {
      const currency = currencies.get(hairdresserId);
      if (!currency) continue;
      const list = result.get(hairdresserId) ?? [];
      list.push({
        ...row,
        price: { amount: price, currency },
        images: images.get(row.hairstyleId) ?? [],
      });
      result.set(hairdresserId, list);
    }
    return result;
  }

  async one(hairdresserId: string, currency: Currency, serviceId: string) {
    const found = await this.byHairdresser(new Map([[hairdresserId, currency]]), { serviceId });
    const service = found.get(hairdresserId)?.[0];
    if (!service) throw new AppError('common.not_found');
    return service;
  }
}
