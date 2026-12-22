import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  index,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { geographyPoint } from '../types.js';
import { files, users } from './01-identity.js';
import { countries } from './02-geography.js';
import { language } from './enums.js';

export const cities = pgTable(
  'cities',
  {
    id: uuid().primaryKey(),
    slug: text().notNull().unique(),
    name: text().notNull(),
    region: text().default('').notNull(),
    countryCode: char('country_code', { length: 2 })
      .notNull()
      .references(() => countries.code, { onDelete: 'restrict' }),
    location: geographyPoint('location').notNull(),
    radiusKm: smallint('radius_km').notNull(),
    heroFileId: uuid('hero_file_id').references(() => files.id, { onDelete: 'set null' }),
    published: boolean().default(false).notNull(),
  },
  (_table) => [check('cities_radius', sql`radius_km > 0`)],
);

export const cityIntros = pgTable(
  'city_intros',
  {
    cityId: uuid('city_id')
      .notNull()
      .references(() => cities.id, { onDelete: 'cascade' }),
    language: language().notNull(),
    body: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.cityId, table.language], name: 'city_intros_pkey' })],
);

export const articles = pgTable(
  'articles',
  {
    id: uuid().primaryKey(),
    slug: text().notNull().unique(),
    language: language().notNull(),
    title: text().notNull(),
    summary: text().notNull(),
    body: text().notNull(),
    coverFileId: uuid('cover_file_id').references(() => files.id, { onDelete: 'set null' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    publishedAt: timestamp('published_at', { withTimezone: true }),
  },
  (table) => [
    index('articles_language_published_at_idx').using(
      'btree',
      table.language.asc().nullsLast(),
      table.publishedAt.desc().nullsFirst(),
    ),
  ],
);
