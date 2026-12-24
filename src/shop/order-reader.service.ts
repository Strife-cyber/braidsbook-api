import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, inArray, or, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { moneySchema } from '../common/money/money.js';
import { makePage } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import {
  countries,
  files,
  orderItems,
  orders,
  places,
  products,
  roles,
  salons,
  userProfiles,
  users,
} from '../db/schema/index.js';
import { placeColumns } from '../geography/place.queries.js';
import type { ListOrdersDto, Order, OrderPageDto } from './order.contracts.js';
import { avatar, isSellersSalon, logo, sellerColumns } from './product.queries.js';
import { ProductReader } from './product-reader.service.js';

const buyer = alias(userProfiles, 'buyer');
const buyerAvatar = alias(files, 'buyer_avatar');

type Row = Awaited<ReturnType<OrderReader['rows']>>[number];

@Injectable()
export class OrderReader {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly fileUrls: FileUrls,
    private readonly products: ProductReader,
  ) {}

  // Only for its buyer and its seller.
  async one(userId: string, orderId: string): Promise<Order> {
    const isTheirs = or(eq(orders.buyerId, userId), eq(orders.sellerId, userId));
    const [order] = await this.present(await this.rows(and(eq(orders.id, orderId), isTheirs)));
    if (!order) throw new AppError('common.not_found');
    return order;
  }

  // Newest first.
  async list(
    side: 'buyerId' | 'sellerId',
    userId: string,
    query: ListOrdersDto,
  ): Promise<OrderPageDto> {
    const where = and(
      eq(orders[side], userId),
      query.status ? eq(orders.status, query.status) : undefined,
    );
    const [rows, [counted]] = await Promise.all([
      this.rows(where)
        .orderBy(desc(orders.createdAt), desc(orders.id))
        .offset(query.offset)
        .limit(query.limit),
      this.db.select({ total: count() }).from(orders).where(where),
    ]);
    return makePage(await this.present(rows), counted?.total ?? 0, query);
  }

  private rows(where: SQL | undefined) {
    return this.db
      .select({
        id: orders.id,
        status: orders.status,
        fulfillment: orders.fulfillment,
        note: orders.note,
        createdAt: orders.createdAt,
        currency: countries.currencyCode,
        deliveryPlace: placeColumns,
        buyer: {
          id: buyer.userId,
          firstName: buyer.firstName,
          lastName: buyer.lastName,
          phone: buyer.phone,
        },
        buyerAvatarKey: buyerAvatar.storageKey,
        seller: sellerColumns,
        sellerPhone: sql<string | null>`coalesce(${salons.phone}, ${userProfiles.phone})`,
      })
      .from(orders)
      .innerJoin(buyer, eq(buyer.userId, orders.buyerId))
      .leftJoin(buyerAvatar, eq(buyerAvatar.id, buyer.avatarFileId))
      .innerJoin(users, eq(users.id, orders.sellerId))
      .innerJoin(roles, eq(roles.id, users.roleId))
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .innerJoin(countries, eq(countries.code, userProfiles.countryCode))
      .leftJoin(avatar, eq(avatar.id, userProfiles.avatarFileId))
      .leftJoin(salons, isSellersSalon)
      .leftJoin(logo, eq(logo.id, salons.logoFileId))
      .leftJoin(places, eq(places.id, orders.deliveryPlaceId))
      .where(where);
  }

  private async itemsOf(orderIds: string[]) {
    if (orderIds.length === 0) return [];
    const rows = await this.db
      .select({
        orderId: orderItems.orderId,
        productId: orderItems.productId,
        name: products.name,
        quantity: orderItems.quantity,
        unitPrice: orderItems.unitPrice,
      })
      .from(orderItems)
      .innerJoin(products, eq(products.id, orderItems.productId))
      .where(inArray(orderItems.orderId, orderIds))
      .orderBy(asc(products.name), asc(products.id));
    const images = await this.products.imagesOf([...new Set(rows.map((row) => row.productId))]);
    return rows.map((row) => ({ ...row, imageUrl: images.get(row.productId)?.[0]?.url ?? null }));
  }

  private async present(rows: Row[]): Promise<Order[]> {
    const items = await this.itemsOf(rows.map((row) => row.id));
    const urlOf = (key: string | null) => key && this.fileUrls.publicUrl(key);
    return rows.map(({ currency: code, seller, sellerPhone, buyerAvatarKey, ...row }) => {
      const currency = moneySchema.shape.currency.parse(code);
      const money = (amount: number) => ({ amount, currency });
      const own = items.filter((item) => item.orderId === row.id);
      const isAgreed = row.status !== 'pending' && row.status !== 'cancelled';
      // Some imported salons have an empty phone.
      const share = (phone: string | null) => (isAgreed ? phone || null : null);
      const { avatarKey, ...person } = seller;
      return {
        ...row,
        items: own.map(({ orderId: _, unitPrice, ...item }) => ({
          ...item,
          unitPrice: money(unitPrice),
          total: money(unitPrice * item.quantity),
        })),
        total: money(own.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)),
        buyer: { ...row.buyer, avatarUrl: urlOf(buyerAvatarKey), phone: share(row.buyer.phone) },
        seller: { ...person, avatarUrl: urlOf(avatarKey), phone: share(sellerPhone) },
        createdAt: row.createdAt.toISOString(),
      };
    });
  }
}
