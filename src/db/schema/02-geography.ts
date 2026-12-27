import { char, index, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { geographyPoint } from '../types.js';
import { users } from './01-identity.js';

export const countries = pgTable('countries', {
  code: char({ length: 2 }).primaryKey(),
  dialCode: text('dial_code').notNull(),
  currencyCode: char('currency_code', { length: 3 }).notNull(),
});

export const places = pgTable(
  'places',
  {
    id: uuid().primaryKey(),
    googlePlaceId: text('google_place_id').unique(),
    label: text().notNull(),
    location: geographyPoint('location').notNull(),
    countryCode: char('country_code', { length: 2 })
      .notNull()
      .references(() => countries.code, { onDelete: 'restrict' }),
    timezone: text().notNull(),
  },
  (table) => [index('places_location_idx').using('gist', table.location)],
);

export const clientHomes = pgTable('client_homes', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  placeId: uuid('place_id')
    .notNull()
    .references(() => places.id, { onDelete: 'restrict' }),
});
