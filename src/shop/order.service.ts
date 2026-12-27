import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { orderItems, orders, products, userProfiles } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { PlaceService } from '../geography/place.service.js';
import { keepAccounts } from '../identity/account-lock.js';
import type { CreateOrderDto, Order } from './order.contracts.js';
import { OrderNotices } from './order-notices.service.js';
import { OrderReader } from './order-reader.service.js';
import { isOnSale } from './product.queries.js';
import { ProductReader } from './product-reader.service.js';

type Status = Order['status'];
type OrderRow = typeof orders.$inferSelect;

// Paid outside the app, when the goods change hands.
@Injectable()
export class OrderService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly places: PlaceService,
    private readonly products: ProductReader,
    private readonly notices: OrderNotices,
    private readonly reader: OrderReader,
  ) {}

  async place(buyerId: string, input: CreateOrderDto): Promise<Order> {
    const id = uuidv7();
    await this.db.transaction(async (tx) => {
      const chosen = await this.reserve(tx, buyerId, input.items);
      const [first] = chosen;
      if (!first) throw new Error('An order has at least one product');
      const { sellerId } = first;
      await keepAccounts(tx, buyerId, [sellerId]);
      const deliveryPlaceId = await this.deliveryPlace(tx, sellerId, input.deliveryPlace);
      const createdAt = this.clock.now();
      const { fulfillment, note } = input;
      await tx
        .insert(orders)
        .values({ id, buyerId, sellerId, fulfillment, deliveryPlaceId, note, createdAt });
      await tx.insert(orderItems).values(
        chosen.map(({ productId, quantity, unitPrice }) => ({
          orderId: id,
          productId,
          quantity,
          unitPrice,
        })),
      );
      await this.notices.plan(tx, id, 'order_placed');
    });
    return this.reader.one(buyerId, id);
  }

  async confirm(userId: string, orderId: string): Promise<Order> {
    return this.move(userId, orderId, 'confirmed', (order) => {
      this.requireSeller(order, userId);
      return order.status === 'pending';
    });
  }

  async ready(userId: string, orderId: string): Promise<Order> {
    return this.move(userId, orderId, 'ready', (order) => {
      this.requireSeller(order, userId);
      return order.status === 'confirmed';
    });
  }

  // Either side says the goods changed hands.
  async deliver(userId: string, orderId: string): Promise<Order> {
    return this.move(userId, orderId, 'delivered', (order) => order.status === 'ready');
  }

  // The buyer until the seller confirms, the seller until it is ready.
  async cancel(userId: string, orderId: string, reason: string): Promise<Order> {
    const isAllowed = (order: OrderRow) =>
      order.status === 'pending' || (order.status === 'confirmed' && order.sellerId === userId);
    return this.move(userId, orderId, 'cancelled', isAllowed, reason);
  }

  private async move(
    userId: string,
    orderId: string,
    status: Status,
    isAllowed: (order: OrderRow) => boolean,
    reason = '',
  ): Promise<Order> {
    await this.db.transaction(async (tx) => {
      const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for('update');
      const isTheirs = order && (order.buyerId === userId || order.sellerId === userId);
      if (!isTheirs) throw new AppError('common.not_found');
      if (!isAllowed(order)) throw new AppError('order.status_conflict');
      await tx.update(orders).set({ status }).where(eq(orders.id, orderId));
      if (status === 'cancelled') await this.restock(tx, orderId);
      const kind = this.notices.kindOf(status, order.sellerId === userId);
      if (kind) await this.notices.plan(tx, orderId, kind, reason);
    });
    return this.reader.one(userId, orderId);
  }

  private requireSeller(order: OrderRow, userId: string): void {
    if (order.sellerId !== userId) throw new AppError('auth.forbidden');
  }

  // Locks the products, always in the same order, so two orders cannot take the last one.
  private async reserve(tx: Tx, buyerId: string, items: CreateOrderDto['items']) {
    const ids = items.map((item) => item.productId);
    const found = await this.products
      .rows(tx)
      .where(and(inArray(products.id, ids), isOnSale(this.clock.now())))
      .orderBy(asc(products.id))
      .for('update', { of: products });
    if (found.length < ids.length) throw new AppError('order.product_unavailable');
    if (new Set(found.map((product) => product.seller.id)).size > 1) {
      throw new AppError('order.several_sellers');
    }
    const chosen = found.map((product) => ({
      productId: product.id,
      sellerId: product.seller.id,
      unitPrice: product.price,
      stock: product.stockQuantity,
      quantity: items.find((item) => item.productId === product.id)?.quantity ?? 0,
    }));
    if (chosen.some((item) => item.sellerId === buyerId)) throw new AppError('order.own_product');
    if (chosen.some((item) => item.stock < item.quantity)) throw new AppError('order.out_of_stock');
    for (const { productId, quantity } of chosen) await this.addStock(tx, productId, -quantity);
    return chosen;
  }

  private async restock(tx: Tx, orderId: string): Promise<void> {
    const items = await tx
      .select({ productId: orderItems.productId, quantity: orderItems.quantity })
      .from(orderItems)
      .where(eq(orderItems.orderId, orderId))
      .orderBy(asc(orderItems.productId));
    for (const { productId, quantity } of items) await this.addStock(tx, productId, quantity);
  }

  private async addStock(tx: Tx, productId: string, quantity: number): Promise<void> {
    await tx
      .update(products)
      .set({ stockQuantity: sql`${products.stockQuantity} + ${quantity}` })
      .where(eq(products.id, productId));
  }

  private async deliveryPlace(
    tx: Tx,
    sellerId: string,
    place: CreateOrderDto['deliveryPlace'],
  ): Promise<string | null> {
    if (!place) return null;
    const [seller] = await tx
      .select({ countryCode: userProfiles.countryCode })
      .from(userProfiles)
      .where(eq(userProfiles.userId, sellerId));
    if (seller?.countryCode !== place.countryCode) throw new AppError('order.other_country');
    return this.places.findOrCreate(tx, place);
  }
}
