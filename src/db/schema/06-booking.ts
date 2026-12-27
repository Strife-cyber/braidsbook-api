import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './01-identity.js';
import { places } from './02-geography.js';
import { hairdressers, salons } from './03-professionals.js';
import { hairstyles } from './04-catalogue.js';
import { bookingMode, offerStatus, reservationStatus, searchOutcome } from './enums.js';

export const rescheduleProposals = pgTable('reschedule_proposals', {
  reservationId: uuid('reservation_id')
    .primaryKey()
    .references(() => reservations.id, { onDelete: 'cascade' }),
  proposedStartsAt: timestamp('proposed_starts_at', { withTimezone: true }).notNull(),
  reason: text().notNull(),
});

export const reservationCancellations = pgTable('reservation_cancellations', {
  reservationId: uuid('reservation_id')
    .primaryKey()
    .references(() => reservations.id, { onDelete: 'cascade' }),
  cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'set null' }),
  reason: text().default('').notNull(),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }).notNull(),
});

export const reservations = pgTable(
  'reservations',
  {
    id: uuid().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    hairdresserId: uuid('hairdresser_id')
      .notNull()
      .references(() => hairdressers.userId, { onDelete: 'restrict' }),
    salonId: uuid('salon_id').references(() => salons.id, { onDelete: 'restrict' }),
    hairstyleId: uuid('hairstyle_id')
      .notNull()
      .references(() => hairstyles.id, { onDelete: 'restrict' }),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    durationMinutes: smallint('duration_minutes').notNull(),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    price: bigint({ mode: 'number' }).notNull(),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    travelFee: bigint('travel_fee', { mode: 'number' }).default(0).notNull(),
    mode: bookingMode().notNull(),
    placeId: uuid('place_id')
      .notNull()
      .references(() => places.id, { onDelete: 'restrict' }),
    status: reservationStatus().default('pending').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('reservations_client_id_idx').on(table.clientId),
    index('reservations_salon_id_idx').on(table.salonId),
    index('reservations_hairdresser_id_starts_at_idx').on(table.hairdresserId, table.startsAt),
    check(
      'reservations_values',
      sql`(duration_minutes > 0) AND (price >= 0) AND (travel_fee >= 0)`,
    ),
  ],
);

export const reservationSearches = pgTable(
  'reservation_searches',
  {
    reservationId: uuid('reservation_id')
      .primaryKey()
      .notNull()
      .references(() => reservations.id, { onDelete: 'cascade' }),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    searchUntil: timestamp('search_until', { withTimezone: true }).notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    outcome: searchOutcome(),
  },
  (_table) => [
    check('reservation_searches_closed_together', sql`(closed_at IS NULL) = (outcome IS NULL)`),
  ],
);

export const searchOffers = pgTable(
  'search_offers',
  {
    reservationId: uuid('reservation_id')
      .notNull()
      .references(() => reservationSearches.reservationId, { onDelete: 'cascade' }),
    hairdresserId: uuid('hairdresser_id')
      .notNull()
      .references(() => hairdressers.userId, { onDelete: 'cascade' }),
    status: offerStatus().default('waiting').notNull(),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    newReservationId: uuid('new_reservation_id')
      .references(() => reservations.id, { onDelete: 'set null' })
      .unique(),
  },
  (table) => [
    primaryKey({ columns: [table.reservationId, table.hairdresserId], name: 'search_offers_pkey' }),
  ],
);
