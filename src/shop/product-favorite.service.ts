import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import type { PaginationQuery } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import { productFavorites, products } from '../db/schema/index.js';
import type { ProductPageDto } from './product.contracts.js';
import { ProductReader } from './product-reader.service.js';

// Every method works on the caller's own list, so there is no other owner to check.
@Injectable()
export class ProductFavoriteService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly reader: ProductReader,
  ) {}

  // A product taken off sale leaves the list, and comes back with it.
  list(userId: string, page: PaginationQuery): Promise<ProductPageDto> {
    const saved = this.db
      .select({ id: productFavorites.productId })
      .from(productFavorites)
      .where(eq(productFavorites.userId, userId));
    return this.reader.onSale(inArray(products.id, saved), page);
  }

  async add(userId: string, productId: string): Promise<void> {
    await this.reader.visible(productId);
    await this.db.insert(productFavorites).values({ userId, productId }).onConflictDoNothing();
  }

  async remove(userId: string, productId: string): Promise<void> {
    await this.db
      .delete(productFavorites)
      .where(and(eq(productFavorites.userId, userId), eq(productFavorites.productId, productId)));
  }
}
