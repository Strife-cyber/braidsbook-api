import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { PaginationQuery } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import { hairdresserFavorites } from '../db/schema/index.js';
import type { HairdresserPageDto } from './hairdresser.contracts.js';
import { HairdresserService } from './hairdresser.service.js';

// Every method works on the caller's own list, so there is no other owner to check.
@Injectable()
export class FavoriteService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly hairdressers: HairdresserService,
  ) {}

  list(userId: string, page: PaginationQuery): Promise<HairdresserPageDto> {
    return this.hairdressers.favoritesOf(userId, page);
  }

  async add(userId: string, hairdresserId: string): Promise<void> {
    await this.hairdressers.requireVisible(hairdresserId);
    await this.db
      .insert(hairdresserFavorites)
      .values({ userId, hairdresserId })
      .onConflictDoNothing();
  }

  async remove(userId: string, hairdresserId: string): Promise<void> {
    await this.db
      .delete(hairdresserFavorites)
      .where(
        and(
          eq(hairdresserFavorites.userId, userId),
          eq(hairdresserFavorites.hairdresserId, hairdresserId),
        ),
      );
  }
}
