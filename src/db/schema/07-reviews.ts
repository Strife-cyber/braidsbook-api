import { sql } from 'drizzle-orm';
import { check, pgTable, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './01-identity.js';
import { reservations } from './06-booking.js';

export const reviewReplies = pgTable('review_replies', {
  reviewId: uuid('review_id')
    .primaryKey()
    .references(() => reviews.reservationId, { onDelete: 'cascade' }),
  repliedBy: uuid('replied_by')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  body: text().notNull(),
  repliedAt: timestamp('replied_at', { withTimezone: true }).defaultNow().notNull(),
});

export const reviews = pgTable(
  'reviews',
  {
    reservationId: uuid('reservation_id')
      .primaryKey()
      .notNull()
      .references(() => reservations.id, { onDelete: 'cascade' }),
    rating: smallint().notNull(),
    comment: text().default('').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (_table) => [check('reviews_rating', sql`(rating >= 1) AND (rating <= 5)`)],
);
