import { Inject, Injectable } from '@nestjs/common';
import { and, eq, max, ne, sql } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { productCategories, products } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import type { ProductCategoryDto } from './admin-content.contracts.js';
import { AuditService } from './audit.service.js';

@Injectable()
export class AdminCategoryService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  create(actorId: string, name: string): Promise<ProductCategoryDto> {
    return this.db.transaction(async (tx) => {
      await this.lock(tx);
      await this.requireFree(tx, name);
      const [last] = await tx.select({ id: max(productCategories.id) }).from(productCategories);
      const id = (last?.id ?? 0) + 1;
      await tx.insert(productCategories).values({ id, name });
      await this.record(tx, actorId, id, 'created', { name });
      return { id, name };
    });
  }

  rename(actorId: string, id: number, name: string): Promise<ProductCategoryDto> {
    return this.db.transaction(async (tx) => {
      await this.lock(tx);
      await this.requireFree(tx, name, id);
      const changed = await tx
        .update(productCategories)
        .set({ name })
        .where(eq(productCategories.id, id))
        .returning({ id: productCategories.id });
      if (changed.length === 0) throw new AppError('common.not_found');
      await this.record(tx, actorId, id, 'renamed', { name });
      return { id, name };
    });
  }

  async remove(actorId: string, id: number): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [category] = await tx
        .select({ name: productCategories.name })
        .from(productCategories)
        .where(eq(productCategories.id, id))
        .for('update');
      if (!category) throw new AppError('common.not_found');
      const used = await tx
        .select({ id: products.id })
        .from(products)
        .where(eq(products.categoryId, id))
        .limit(1);
      if (used.length > 0) throw new AppError('product.category_in_use');
      await tx.delete(productCategories).where(eq(productCategories.id, id));
      await this.record(tx, actorId, id, 'deleted', { name: category.name });
    });
  }

  // One change at a time, so two new categories never get the same number.
  private async lock(tx: Tx): Promise<void> {
    await tx.execute(sql`LOCK TABLE ${productCategories} IN SHARE ROW EXCLUSIVE MODE`);
  }

  private async requireFree(tx: Tx, name: string, except = -1): Promise<void> {
    const same = await tx
      .select({ id: productCategories.id })
      .from(productCategories)
      .where(
        and(
          eq(sql`lower(${productCategories.name})`, name.toLowerCase()),
          ne(productCategories.id, except),
        ),
      );
    if (same.length > 0) throw new AppError('product.category_exists');
  }

  private record(tx: Tx, actorId: string, id: number, what: string, details: object) {
    return this.audit.record(tx, {
      actorId,
      action: `product_category.${what}`,
      entityType: 'product_category',
      entityId: String(id),
      details,
    });
  }
}
