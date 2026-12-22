import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, type SQL } from 'drizzle-orm';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage, type PaginationQuery } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import { files, orderItems, orders, productReviews, userProfiles } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { ProductReader } from './product-reader.service.js';
import type {
  ProductReviewDto,
  ProductReviewPageDto,
  WriteProductReviewDto,
} from './product-review.contracts.js';

// A buyer has one review per product, attached to one of the orders in which they received it.
@Injectable()
export class ProductReviewService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly fileUrls: FileUrls,
    private readonly products: ProductReader,
  ) {}

  // Newest first.
  async list(productId: string, query: PaginationQuery): Promise<ProductReviewPageDto> {
    await this.products.visible(productId);
    const where = eq(productReviews.productId, productId);
    const [items, [counted]] = await Promise.all([
      this.read(where, query),
      this.db.select({ total: count() }).from(productReviews).where(where),
    ]);
    return makePage(items, counted?.total ?? 0, query);
  }

  async mine(buyerId: string, productId: string): Promise<ProductReviewDto> {
    const where = and(eq(productReviews.productId, productId), eq(orders.buyerId, buyerId));
    const [review] = await this.read(where, { offset: 0, limit: 1 });
    if (!review) throw new AppError('common.not_found');
    return review;
  }

  // Changing a review keeps its date.
  async write(
    buyerId: string,
    productId: string,
    input: WriteProductReviewDto,
  ): Promise<ProductReviewDto> {
    await this.db.transaction(async (tx) => {
      const [latest] = await this.received(tx, buyerId, productId);
      if (!latest) throw new AppError('product.not_received');
      const reviewed = await this.reviewedOrder(tx, buyerId, productId);
      if (reviewed) {
        await tx.update(productReviews).set(input).where(this.isReview(reviewed, productId));
        return;
      }
      const createdAt = this.clock.now();
      await tx
        .insert(productReviews)
        .values({ ...input, orderId: latest.id, productId, createdAt });
    });
    return this.mine(buyerId, productId);
  }

  async remove(buyerId: string, productId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.received(tx, buyerId, productId);
      const reviewed = await this.reviewedOrder(tx, buyerId, productId);
      if (!reviewed) throw new AppError('common.not_found');
      await tx.delete(productReviews).where(this.isReview(reviewed, productId));
    });
  }

  // The lock makes two reviews at once count one after the other.
  private received(tx: Tx, buyerId: string, productId: string) {
    return tx
      .select({ id: orders.id })
      .from(orders)
      .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
      .where(
        and(
          eq(orders.buyerId, buyerId),
          eq(orders.status, 'delivered'),
          eq(orderItems.productId, productId),
        ),
      )
      .orderBy(desc(orders.createdAt), desc(orders.id))
      .for('update', { of: orders });
  }

  private async reviewedOrder(tx: Tx, buyerId: string, productId: string) {
    const [review] = await tx
      .select({ orderId: productReviews.orderId })
      .from(productReviews)
      .innerJoin(orders, eq(orders.id, productReviews.orderId))
      .where(and(eq(productReviews.productId, productId), eq(orders.buyerId, buyerId)));
    return review?.orderId;
  }

  private isReview(orderId: string, productId: string): SQL | undefined {
    return and(eq(productReviews.orderId, orderId), eq(productReviews.productId, productId));
  }

  private async read(where: SQL | undefined, page: PaginationQuery): Promise<ProductReviewDto[]> {
    const rows = await this.db
      .select({
        rating: productReviews.rating,
        comment: productReviews.comment,
        createdAt: productReviews.createdAt,
        author: {
          id: userProfiles.userId,
          firstName: userProfiles.firstName,
          lastName: userProfiles.lastName,
        },
        avatarKey: files.storageKey,
      })
      .from(productReviews)
      .innerJoin(orders, eq(orders.id, productReviews.orderId))
      .innerJoin(userProfiles, eq(userProfiles.userId, orders.buyerId))
      .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
      .where(where)
      .orderBy(desc(productReviews.createdAt), desc(productReviews.orderId))
      .offset(page.offset)
      .limit(page.limit);
    return rows.map(({ avatarKey, createdAt, author, ...review }) => ({
      ...review,
      createdAt: createdAt.toISOString(),
      author: { ...author, avatarUrl: avatarKey && this.fileUrls.publicUrl(avatarKey) },
    }));
  }
}
