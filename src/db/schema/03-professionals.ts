import {
  bigint,
  index,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { citext } from '../types.js';
import { files, users } from './01-identity.js';
import { places } from './02-geography.js';
import { calendars } from './05-availability.js';
import { memberStatus, salonStatus, serviceMode } from './enums.js';

export const hairdressers = pgTable('hairdressers', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  serviceMode: serviceMode('service_mode').notNull(),
  // You can use { mode: "bigint" } if numbers are exceeding js number limitations
  travelFee: bigint('travel_fee', { mode: 'number' }).default(0).notNull(),
  bio: text().default('').notNull(),
  placeId: uuid('place_id')
    .notNull()
    .references(() => places.id, { onDelete: 'restrict' }),
  calendarId: uuid('calendar_id')
    .notNull()
    .references(() => calendars.id, { onDelete: 'restrict' })
    .unique(),
});

export const salons = pgTable('salons', {
  id: uuid().primaryKey(),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  name: text().notNull(),
  description: text().default('').notNull(),
  phone: text().notNull(),
  email: citext('email').notNull(),
  placeId: uuid('place_id')
    .notNull()
    .references(() => places.id, { onDelete: 'restrict' }),
  calendarId: uuid('calendar_id')
    .notNull()
    .references(() => calendars.id, { onDelete: 'restrict' })
    .unique(),
  logoFileId: uuid('logo_file_id').references(() => files.id, { onDelete: 'set null' }),
  coverFileId: uuid('cover_file_id').references(() => files.id, { onDelete: 'set null' }),
  status: salonStatus().default('active').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const salonMembers = pgTable(
  'salon_members',
  {
    hairdresserId: uuid('hairdresser_id')
      .primaryKey()
      .references(() => hairdressers.userId, { onDelete: 'cascade' }),
    salonId: uuid('salon_id')
      .notNull()
      .references(() => salons.id, { onDelete: 'cascade' }),
    staffRoleId: smallint('staff_role_id')
      .notNull()
      .references(() => staffRoles.id, { onDelete: 'restrict' }),
    status: memberStatus().default('active').notNull(),
    joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('salon_members_salon_id_idx').on(table.salonId)],
);

export const staffRoles = pgTable('staff_roles', {
  id: smallint().primaryKey(),
  name: text().notNull().unique(),
});

export const hairdresserPhotos = pgTable(
  'hairdresser_photos',
  {
    hairdresserId: uuid('hairdresser_id')
      .notNull()
      .references(() => hairdressers.userId, { onDelete: 'cascade' }),
    fileId: uuid('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.hairdresserId, table.fileId], name: 'hairdresser_photos_pkey' }),
  ],
);

export const hairdresserFavorites = pgTable(
  'hairdresser_favorites',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    hairdresserId: uuid('hairdresser_id')
      .notNull()
      .references(() => hairdressers.userId, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({
      columns: [table.userId, table.hairdresserId],
      name: 'hairdresser_favorites_pkey',
    }),
  ],
);

export const salonPhotos = pgTable(
  'salon_photos',
  {
    salonId: uuid('salon_id')
      .notNull()
      .references(() => salons.id, { onDelete: 'cascade' }),
    fileId: uuid('file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.salonId, table.fileId], name: 'salon_photos_pkey' })],
);

export const salonInvitations = pgTable(
  'salon_invitations',
  {
    salonId: uuid('salon_id')
      .notNull()
      .references(() => salons.id, { onDelete: 'cascade' }),
    hairdresserId: uuid('hairdresser_id')
      .notNull()
      .references(() => hairdressers.userId, { onDelete: 'cascade' }),
    invitedBy: uuid('invited_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.salonId, table.hairdresserId], name: 'salon_invitations_pkey' }),
  ],
);

export const emailInvitations = pgTable(
  'email_invitations',
  {
    id: uuid().primaryKey(),
    salonId: uuid('salon_id')
      .notNull()
      .references(() => salons.id, { onDelete: 'cascade' }),
    email: citext('email').notNull(),
    codeHash: text('code_hash').notNull().unique(),
    invitedBy: uuid('invited_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [unique('email_invitations_salon_id_email_key').on(table.salonId, table.email)],
);
