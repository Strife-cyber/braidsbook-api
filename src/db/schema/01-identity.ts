import {
  boolean,
  char,
  index,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { citext } from '../types.js';
import { adminLevel, language, socialProvider, userStatus, verificationPurpose } from './enums.js';

export const roles = pgTable('roles', {
  id: smallint().primaryKey(),
  name: text().notNull().unique(),
});

export const users = pgTable('users', {
  id: uuid().primaryKey(),
  email: citext('email').notNull().unique(),
  roleId: smallint('role_id').references(() => roles.id, { onDelete: 'restrict' }),
  emailVerified: boolean('email_verified').default(false).notNull(),
  passwordHash: text('password_hash'),
  status: userStatus().default('active').notNull(),
  suspendedUntil: timestamp('suspended_until', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const administrators = pgTable('administrators', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  level: adminLevel().notNull(),
  grantedBy: uuid('granted_by').references(() => users.id, { onDelete: 'set null' }),
  grantedAt: timestamp('granted_at', { withTimezone: true }).defaultNow().notNull(),
});

export const userProfiles = pgTable('user_profiles', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  // Null when they gave none: clients are called through the app.
  phone: text(),
  countryCode: char('country_code', { length: 2 }).notNull(),
  language: language().default('fr').notNull(),
  avatarFileId: uuid('avatar_file_id').references(() => files.id, { onDelete: 'set null' }),
});

export const files = pgTable('files', {
  id: uuid().primaryKey(),
  storageKey: text('storage_key').notNull().unique(),
  mimeType: text('mime_type').notNull(),
  uploadedAt: timestamp('uploaded_at', { withTimezone: true }).defaultNow().notNull(),
});

export const loginSessions = pgTable(
  'login_sessions',
  {
    id: uuid().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('login_sessions_user_id_idx').on(table.userId),
    index('login_sessions_expires_at_idx').on(table.expiresAt),
  ],
);

export const socialLogins = pgTable(
  'social_logins',
  {
    provider: socialProvider().notNull(),
    providerUserId: text('provider_user_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.provider, table.providerUserId], name: 'social_logins_pkey' }),
  ],
);

export const verificationCodes = pgTable(
  'verification_codes',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: verificationPurpose().notNull(),
    secretHash: text('secret_hash').notNull(),
    wrongAttempts: smallint('wrong_attempts').default(0).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.purpose], name: 'verification_codes_pkey' }),
  ],
);
