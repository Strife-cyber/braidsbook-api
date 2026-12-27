import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  index,
  integer,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './01-identity.js';
import { salons } from './03-professionals.js';
import { reservations } from './06-booking.js';
import { discountType, pointReason } from './enums.js';

// Only a plain percentage works in every currency; any amount needs one.
const needsCurrency = sql`(currency_code IS NOT NULL) OR (discount_type = 'percentage' AND min_amount = 0 AND max_discount IS NULL)`;

export const loyaltyPointEntries = pgTable(
  'loyalty_point_entries',
  {
    id: uuid().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    points: integer().notNull(),
    reason: pointReason().notNull(),
    reservationId: uuid('reservation_id').references(() => reservations.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('loyalty_point_entries_client_id_idx').on(table.clientId)],
);

export const couponRedemptions = pgTable('coupon_redemptions', {
  couponId: uuid('coupon_id')
    .primaryKey()
    .references(() => coupons.id, { onDelete: 'restrict' }),
  reservationId: uuid('reservation_id')
    .notNull()
    .references(() => reservations.id, { onDelete: 'cascade' })
    .unique(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  amount: bigint({ mode: 'number' }).notNull(),
});

export const promoCodes = pgTable(
  'promo_codes',
  {
    id: uuid().primaryKey(),
    code: text().notNull().unique(),
    name: text().notNull(),
    discountType: discountType('discount_type').notNull(),
    discountValue: integer('discount_value').notNull(),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    minAmount: bigint('min_amount', { mode: 'number' }).default(0).notNull(),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    maxDiscount: bigint('max_discount', { mode: 'number' }),
    currencyCode: char('currency_code', { length: 3 }),
    salonId: uuid('salon_id').references(() => salons.id, { onDelete: 'cascade' }),
    maxUses: integer('max_uses'),
    validFrom: timestamp('valid_from', { withTimezone: true }).notNull(),
    validUntil: timestamp('valid_until', { withTimezone: true }),
    active: boolean().default(true).notNull(),
  },
  (_table) => [check('promo_codes_currency', needsCurrency)],
);

export const promoCodeRedemptions = pgTable(
  'promo_code_redemptions',
  {
    reservationId: uuid('reservation_id')
      .primaryKey()
      .references(() => reservations.id, { onDelete: 'cascade' }),
    promoCodeId: uuid('promo_code_id')
      .notNull()
      .references(() => promoCodes.id, { onDelete: 'restrict' }),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    amount: bigint({ mode: 'number' }).notNull(),
  },
  (table) => [index('promo_code_redemptions_promo_code_id_idx').on(table.promoCodeId)],
);

export const referralCodes = pgTable('referral_codes', {
  clientId: uuid('client_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  code: text().notNull().unique(),
});

export const referrals = pgTable('referrals', {
  referredId: uuid('referred_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  sponsorId: uuid('sponsor_id')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  referredAt: timestamp('referred_at', { withTimezone: true }).defaultNow().notNull(),
});

export const coupons = pgTable(
  'coupons',
  {
    id: uuid().primaryKey(),
    code: text().notNull().unique(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    discountType: discountType('discount_type').notNull(),
    discountValue: integer('discount_value').notNull(),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    minAmount: bigint('min_amount', { mode: 'number' }).default(0).notNull(),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    maxDiscount: bigint('max_discount', { mode: 'number' }),
    currencyCode: char('currency_code', { length: 3 }),
    validFrom: timestamp('valid_from', { withTimezone: true }).notNull(),
    validUntil: timestamp('valid_until', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('coupons_client_id_idx').on(table.clientId),

    check('coupons_dates', sql`valid_until > valid_from`),
    check('coupons_currency', needsCurrency),
  ],
);

export const loyaltyRewards = pgTable(
  'loyalty_rewards',
  {
    id: uuid().primaryKey(),
    name: text().notNull(),
    pointsCost: integer('points_cost').notNull(),
    discountType: discountType('discount_type').notNull(),
    discountValue: integer('discount_value').notNull(),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    minAmount: bigint('min_amount', { mode: 'number' }).default(0).notNull(),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    maxDiscount: bigint('max_discount', { mode: 'number' }),
    currencyCode: char('currency_code', { length: 3 }),
    validDays: smallint('valid_days').notNull(),
    active: boolean().default(true).notNull(),
  },
  (_table) => [
    check(
      'loyalty_rewards_values',
      sql`(points_cost > 0) AND (valid_days > 0) AND (discount_value > 0)`,
    ),
    check('loyalty_rewards_currency', needsCurrency),
  ],
);
