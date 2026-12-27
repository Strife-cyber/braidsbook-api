import { sql } from 'drizzle-orm';
import { check, date, index, pgTable, primaryKey, text, time, uuid } from 'drizzle-orm/pg-core';
import { users } from './01-identity.js';
import { hairdressers } from './03-professionals.js';
import { timeOffStatus, timeOffType, weekday } from './enums.js';

export const calendars = pgTable('calendars', {
  id: uuid().primaryKey(),
});

export const timeOff = pgTable(
  'time_off',
  {
    id: uuid().primaryKey(),
    hairdresserId: uuid('hairdresser_id')
      .notNull()
      .references(() => hairdressers.userId, { onDelete: 'cascade' }),
    type: timeOffType().notNull(),
    fromDate: date('from_date').notNull(),
    toDate: date('to_date').notNull(),
    reason: text().default('').notNull(),
    status: timeOffStatus().default('pending').notNull(),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (table) => [
    index('time_off_hairdresser_id_idx').on(table.hairdresserId),
    check('time_off_order', sql`to_date >= from_date`),
  ],
);

export const calendarDaysOff = pgTable(
  'calendar_days_off',
  {
    calendarId: uuid('calendar_id')
      .notNull()
      .references(() => calendars.id, { onDelete: 'cascade' }),
    onDate: date('on_date').notNull(),
    label: text().default('').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.calendarId, table.onDate], name: 'calendar_days_off_pkey' }),
  ],
);

export const calendarWeeklyHours = pgTable(
  'calendar_weekly_hours',
  {
    calendarId: uuid('calendar_id')
      .notNull()
      .references(() => calendars.id, { onDelete: 'cascade' }),
    weekday: weekday().notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.calendarId, table.weekday, table.startTime],
      name: 'calendar_weekly_hours_pkey',
    }),
    check('calendar_weekly_hours_order', sql`end_time > start_time`),
  ],
);

export const calendarSpecialHours = pgTable(
  'calendar_special_hours',
  {
    calendarId: uuid('calendar_id')
      .notNull()
      .references(() => calendars.id, { onDelete: 'cascade' }),
    onDate: date('on_date').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.calendarId, table.onDate, table.startTime],
      name: 'calendar_special_hours_pkey',
    }),
    check('calendar_special_hours_order', sql`end_time > start_time`),
  ],
);
