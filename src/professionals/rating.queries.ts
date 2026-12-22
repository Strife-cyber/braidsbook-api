import { type Column, eq, sql } from 'drizzle-orm';
import { alias, QueryBuilder } from 'drizzle-orm/pg-core';
import { reservations, reviews } from '../db/schema/index.js';

const review = alias(reviews, 'r');
const booking = alias(reservations, 'b');

// The reviews of the bookings where `owner` (their hairdresser or salon) is `id`.
export function ratingOf(owner: 'hairdresserId' | 'salonId', id: Column) {
  const about = (value: ReturnType<typeof sql>) =>
    new QueryBuilder()
      .select({ value })
      .from(review)
      .innerJoin(booking, eq(booking.id, review.reservationId))
      .where(eq(booking[owner], id));
  return {
    average: sql<number | null>`${about(sql`round(avg(${review.rating}), 1)::float8`)}`,
    count: sql<number>`${about(sql`count(*)::int`)}`,
  };
}
