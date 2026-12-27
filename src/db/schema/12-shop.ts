import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { files, users } from './01-identity.js';
import { places } from './02-geography.js';
import { fulfillment, orderStatus, productStatus } from './enums.js';

export const productCategories = pgTable('product_categories', {
  id: smallint().primaryKey(),
  name: text().notNull().unique(),
});

export const orders = pgTable(
  'orders',
  {
    id: uuid().primaryKey(),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    fulfillment: fulfillment().notNull(),
    deliveryPlaceId: uuid('delivery_place_id').references(() => places.id, {
      onDelete: 'restrict',
    }),
    note: text().default('').notNull(),
    status: orderStatus().default('pending').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('orders_buyer_id_idx').on(table.buyerId),
    index('orders_seller_id_idx').on(table.sellerId),
  ],
);

export const announcements = pgTable('announcements', {
  id: uuid().primaryKey(),
  title: text().notNull(),
  body: text().default('').notNull(),
  closingText: text('closing_text').default('').notNull(),
  active: boolean().default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const products = pgTable(
  'products',
  {
    id: uuid().primaryKey(),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    categoryId: smallint('category_id')
      .notNull()
      .references(() => productCategories.id, { onDelete: 'restrict' }),
    name: text().notNull(),
    description: text().default('').notNull(),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    price: bigint({ mode: 'number' }).notNull(),
    stockQuantity: integer('stock_quantity').notNull(),
    status: productStatus().default('active').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('products_seller_id_idx').on(table.sellerId),
    check('products_values', sql`(price >= 0) AND (stock_quantity >= 0)`),
  ],
);

export const productFavorites = pgTable(
  'product_favorites',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.productId], name: 'product_favorites_pkey' }),
  ],
);

export const productImages = pgTable(
  'product_images',
  {
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    position: smallint().notNull(),
    fileId: uuid('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'restrict' }),
  },
  (table) => [
    primaryKey({ columns: [table.productId, table.position], name: 'product_images_pkey' }),
  ],
);

export const announcementImages = pgTable(
  'announcement_images',
  {
    announcementId: uuid('announcement_id')
      .notNull()
      .references(() => announcements.id, { onDelete: 'cascade' }),
    position: smallint().notNull(),
    fileId: uuid('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'restrict' }),
  },
  (table) => [
    primaryKey({
      columns: [table.announcementId, table.position],
      name: 'announcement_images_pkey',
    }),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    quantity: smallint().notNull(),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    unitPrice: bigint('unit_price', { mode: 'number' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.orderId, table.productId], name: 'order_items_pkey' }),
    check('order_items_values', sql`(quantity > 0) AND (unit_price >= 0)`),
  ],
);

export const productReviews = pgTable(
  'product_reviews',
  {
    orderId: uuid('order_id').notNull(),
    productId: uuid('product_id').notNull(),
    rating: smallint().notNull(),
    comment: text().default('').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.orderId, table.productId],
      foreignColumns: [orderItems.orderId, orderItems.productId],
      name: 'product_reviews_order_id_product_id_fkey',
    }).onDelete('cascade'),
    primaryKey({ columns: [table.orderId, table.productId], name: 'product_reviews_pkey' }),
    check('product_reviews_rating', sql`(rating >= 1) AND (rating <= 5)`),
  ],
);
