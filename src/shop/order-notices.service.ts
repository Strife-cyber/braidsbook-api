import { Injectable } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { FileUrls } from '../common/files/file-urls.js';
import { moneySchema } from '../common/money/money.js';
import {
  countries,
  files,
  orderItems,
  orders,
  productImages,
  products,
  salons,
  userProfiles,
  users,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { AccountNotices } from '../notifications/account-notice.service.js';
import type { OrderKind } from '../notifications/order-notice-text.js';
import type { Order } from './order.contracts.js';
import { isSellersSalon, sellerColumns } from './product.queries.js';

const buyer = alias(userProfiles, 'buyer');
const TO_SELLER: OrderKind[] = ['order_placed', 'order_withdrawn', 'order_received'];

@Injectable()
export class OrderNotices {
  constructor(
    private readonly notices: AccountNotices,
    private readonly fileUrls: FileUrls,
  ) {}

  // What to tell the other side about a change; nothing about an order going back to waiting.
  kindOf(status: Order['status'], isBySeller: boolean): OrderKind | null {
    switch (status) {
      case 'confirmed':
        return 'order_confirmed';
      case 'ready':
        return 'order_ready';
      case 'delivered':
        return isBySeller ? 'order_delivered' : 'order_received';
      case 'cancelled':
        return isBySeller ? 'order_cancelled' : 'order_withdrawn';
      default:
        return null;
    }
  }

  async plan(tx: Tx, orderId: string, kind: OrderKind, reason = ''): Promise<void> {
    const [order] = await tx
      .select({
        buyerId: orders.buyerId,
        sellerId: orders.sellerId,
        fulfillment: orders.fulfillment,
        buyerName: buyer.firstName,
        sellerName: sellerColumns.name,
        currency: countries.currencyCode,
      })
      .from(orders)
      .innerJoin(buyer, eq(buyer.userId, orders.buyerId))
      .innerJoin(users, eq(users.id, orders.sellerId))
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .innerJoin(countries, eq(countries.code, userProfiles.countryCode))
      .leftJoin(salons, isSellersSalon)
      .where(eq(orders.id, orderId));
    if (!order) throw new Error('The order was not saved');
    const items = await tx
      .select({ quantity: orderItems.quantity, unitPrice: orderItems.unitPrice })
      .from(orderItems)
      .where(eq(orderItems.orderId, orderId));
    const toSeller = TO_SELLER.includes(kind);
    await this.notices.plan(tx, toSeller ? order.sellerId : order.buyerId, {
      kind,
      orderId,
      name: toSeller ? order.buyerName : order.sellerName,
      count: items.reduce((sum, item) => sum + item.quantity, 0),
      total: {
        amount: items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0),
        currency: moneySchema.shape.currency.parse(order.currency),
      },
      isDelivery: order.fulfillment === 'delivery',
      reason,
      imageUrl: await this.pictureOf(tx, orderId),
    });
  }

  private async pictureOf(tx: Tx, orderId: string): Promise<string | null> {
    const [picture] = await tx
      .select({ storageKey: files.storageKey })
      .from(orderItems)
      .innerJoin(products, eq(products.id, orderItems.productId))
      .innerJoin(productImages, eq(productImages.productId, products.id))
      .innerJoin(files, eq(files.id, productImages.fileId))
      .where(eq(orderItems.orderId, orderId))
      .orderBy(asc(products.name), asc(products.id), asc(productImages.position))
      .limit(1);
    return picture ? this.fileUrls.publicUrl(picture.storageKey) : null;
  }
}
