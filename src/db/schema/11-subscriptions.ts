import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './01-identity.js';
import { planResource, subscriptionStatus } from './enums.js';

export const plans = pgTable('plans', {
  id: uuid().primaryKey(),
  code: text().notNull().unique(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  price: bigint({ mode: 'number' }).notNull(),
  currency: char({ length: 3 }).notNull(),
  stripePriceId: text('stripe_price_id').unique(),
  active: boolean().default(true).notNull(),
});

export const billingCustomers = pgTable('billing_customers', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  stripeCustomerId: text('stripe_customer_id').notNull().unique(),
});

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: uuid().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => billingCustomers.userId, { onDelete: 'restrict' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => plans.id, { onDelete: 'restrict' }),
    stripeSubscriptionId: text('stripe_subscription_id').notNull().unique(),
    status: subscriptionStatus().notNull(),
    currentPeriodStart: timestamp('current_period_start', { withTimezone: true }).notNull(),
    currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }).notNull(),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('subscriptions_one_live_per_user')
      .using('btree', table.userId.asc().nullsLast())
      .where(sql`(status <> 'canceled'::subscription_status)`),
  ],
);

export const planLimits = pgTable(
  'plan_limits',
  {
    planId: uuid('plan_id')
      .notNull()
      .references(() => plans.id, { onDelete: 'cascade' }),
    resource: planResource().notNull(),
    maxAmount: integer('max_amount').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.planId, table.resource], name: 'plan_limits_pkey' }),
    check('plan_limits_values', sql`max_amount >= 0`),
  ],
);
