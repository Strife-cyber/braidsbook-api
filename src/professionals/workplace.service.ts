import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error.js';
import { type Currency, moneySchema } from '../common/money/money.js';
import { DB, type Db } from '../db/db.module.js';
import { countries, hairdressers, places, salonMembers, salons } from '../db/schema/index.js';

export type Workplace = {
  calendarId: string;
  salonId: string | null;
  // Whose plan applies: the salon owner's for salon staff.
  planOwnerId: string;
  timezone: string;
  currency: Currency;
};

// Where a hairdresser works: their own place, or the salon they are a member of.
@Injectable()
export class WorkplaceService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async of(hairdresserId: string): Promise<Workplace> {
    const [row] = await this.db
      .select({
        calendarId: hairdressers.calendarId,
        salonId: salons.id,
        planOwnerId: sql<string>`coalesce(${salons.ownerId}, ${hairdressers.userId})`,
        timezone: places.timezone,
        currency: countries.currencyCode,
      })
      .from(hairdressers)
      .leftJoin(
        salonMembers,
        and(eq(salonMembers.hairdresserId, hairdressers.userId), eq(salonMembers.status, 'active')),
      )
      .leftJoin(salons, eq(salons.id, salonMembers.salonId))
      .innerJoin(places, eq(places.id, sql`coalesce(${salons.placeId}, ${hairdressers.placeId})`))
      .innerJoin(countries, eq(countries.code, places.countryCode))
      .where(eq(hairdressers.userId, hairdresserId));
    if (!row) throw new AppError('common.not_found');
    return { ...row, currency: moneySchema.shape.currency.parse(row.currency) };
  }
}
