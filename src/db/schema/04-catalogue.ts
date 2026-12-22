import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { files, users } from './01-identity.js';
import { hairdressers, salonMembers, salons } from './03-professionals.js';
import { hairstyleType } from './enums.js';

export const hairstyles = pgTable('hairstyles', {
  id: uuid().primaryKey(),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  isOfficial: boolean('is_official').default(false).notNull(),
  name: text().notNull(),
  description: text().default('').notNull(),
  type: hairstyleType().default('other').notNull(),
});

export const hairdresserServices = pgTable(
  'hairdresser_services',
  {
    id: uuid().primaryKey(),
    hairdresserId: uuid('hairdresser_id')
      .notNull()
      .references(() => hairdressers.userId, { onDelete: 'cascade' }),
    hairstyleId: uuid('hairstyle_id')
      .notNull()
      .references(() => hairstyles.id, { onDelete: 'restrict' }),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    price: bigint({ mode: 'number' }).notNull(),
    durationMinutes: smallint('duration_minutes').notNull(),
  },
  (table) => [
    unique('hairdresser_services_hairdresser_id_hairstyle_id_key').on(
      table.hairdresserId,
      table.hairstyleId,
    ),
    check('hairdresser_services_values', sql`(price >= 0) AND (duration_minutes > 0)`),
  ],
);

export const salonServices = pgTable(
  'salon_services',
  {
    id: uuid().primaryKey(),
    salonId: uuid('salon_id')
      .notNull()
      .references(() => salons.id, { onDelete: 'cascade' }),
    hairstyleId: uuid('hairstyle_id')
      .notNull()
      .references(() => hairstyles.id, { onDelete: 'restrict' }),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    price: bigint({ mode: 'number' }).notNull(),
    durationMinutes: smallint('duration_minutes').notNull(),
  },
  (table) => [
    unique('salon_services_salon_id_hairstyle_id_key').on(table.salonId, table.hairstyleId),
    check('salon_services_values', sql`(price >= 0) AND (duration_minutes > 0)`),
  ],
);

export const hairstyleImages = pgTable(
  'hairstyle_images',
  {
    hairstyleId: uuid('hairstyle_id')
      .notNull()
      .references(() => hairstyles.id, { onDelete: 'cascade' }),
    fileId: uuid('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.hairstyleId, table.fileId], name: 'hairstyle_images_pkey' }),
  ],
);

export const salonServiceHairdressers = pgTable(
  'salon_service_hairdressers',
  {
    serviceId: uuid('service_id')
      .notNull()
      .references(() => salonServices.id, { onDelete: 'cascade' }),
    hairdresserId: uuid('hairdresser_id')
      .notNull()
      .references(() => salonMembers.hairdresserId, { onDelete: 'cascade' }),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    price: bigint({ mode: 'number' }).notNull(),
    durationMinutes: smallint('duration_minutes').notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.serviceId, table.hairdresserId],
      name: 'salon_service_hairdressers_pkey',
    }),
    check('salon_service_hairdressers_values', sql`(price >= 0) AND (duration_minutes > 0)`),
  ],
);

export const serviceProposals = pgTable(
  'service_proposals',
  {
    id: uuid().primaryKey(),
    hairdresserId: uuid('hairdresser_id')
      .notNull()
      .references(() => salonMembers.hairdresserId, { onDelete: 'cascade' }),
    hairstyleId: uuid('hairstyle_id')
      .notNull()
      .references(() => hairstyles.id, { onDelete: 'restrict' }),
    price: bigint({ mode: 'number' }).notNull(),
    durationMinutes: smallint('duration_minutes').notNull(),
    note: text().default('').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('service_proposals_hairdresser_id_hairstyle_id_key').on(
      table.hairdresserId,
      table.hairstyleId,
    ),
    check('service_proposals_values', sql`(price >= 0) AND (duration_minutes > 0)`),
  ],
);
