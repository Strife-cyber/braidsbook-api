import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { products } from '../db/schema/index.js';
import { AccountNotices } from '../notifications/account-notice.service.js';
import type { ProductDto } from '../shop/product.contracts.js';
import { ProductReader } from '../shop/product-reader.service.js';
import type { ProductStatusDto } from './admin-moderation.contracts.js';
import { AuditService } from './audit.service.js';

@Injectable()
export class AdminProductService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly reader: ProductReader,
    private readonly notices: AccountNotices,
    private readonly audit: AuditService,
  ) {}

  // Lifting a block puts the product back on sale; one its seller archived stays archived.
  async setStatus(
    actorId: string,
    productId: string,
    { status, reason }: ProductStatusDto,
  ): Promise<ProductDto> {
    await this.db.transaction(async (tx) => {
      const [product] = await tx
        .select({ name: products.name, sellerId: products.sellerId, status: products.status })
        .from(products)
        .where(eq(products.id, productId))
        .for('update');
      if (!product) throw new AppError('common.not_found');
      const isBlocked = product.status === 'blocked';
      if (isBlocked === (status === 'blocked')) return;
      await tx.update(products).set({ status }).where(eq(products.id, productId));
      await this.audit.record(tx, {
        actorId,
        action: isBlocked ? 'product.unblocked' : 'product.blocked',
        entityType: 'product',
        entityId: productId,
        details: { reason },
      });
      const kind = isBlocked ? 'moderation_product_restored' : 'moderation_product_blocked';
      const notice = { kind, name: product.name, reason, days: null } as const;
      await this.notices.plan(tx, product.sellerId, notice);
    });
    return this.reader.one(productId);
  }
}
