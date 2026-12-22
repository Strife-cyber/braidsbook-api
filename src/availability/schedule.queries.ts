import { and, eq, gte, inArray, lt, lte, ne, sql } from 'drizzle-orm';
import type { Db } from '../db/db.module.js';
import {
  calendarDaysOff,
  calendarSpecialHours,
  calendarWeeklyHours,
  rescheduleProposals,
  reservations,
  timeOff,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import type { Period } from './free-times.js';
import type { Calendar } from './working-hours.js';

type Reader = Db | Tx;

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const shiftOf = (row: { startTime: string; endTime: string }) => ({
  start: minutesOf(row.startTime),
  end: minutesOf(row.endTime),
});

export async function loadCalendars(
  db: Reader,
  ids: string[],
  from: string,
): Promise<Map<string, Calendar>> {
  const calendars = new Map<string, Calendar>(
    ids.map((id) => [id, { weekly: [], special: [], daysOff: new Set() }]),
  );
  if (ids.length === 0) return calendars;
  const [weekly, special, daysOff] = await Promise.all([
    db.select().from(calendarWeeklyHours).where(inArray(calendarWeeklyHours.calendarId, ids)),
    db
      .select()
      .from(calendarSpecialHours)
      .where(
        and(inArray(calendarSpecialHours.calendarId, ids), gte(calendarSpecialHours.onDate, from)),
      ),
    db
      .select()
      .from(calendarDaysOff)
      .where(and(inArray(calendarDaysOff.calendarId, ids), gte(calendarDaysOff.onDate, from))),
  ]);
  for (const row of weekly) {
    calendars.get(row.calendarId)?.weekly.push({ ...shiftOf(row), weekday: row.weekday });
  }
  for (const row of special) {
    calendars.get(row.calendarId)?.special.push({ ...shiftOf(row), date: row.onDate });
  }
  for (const row of daysOff) calendars.get(row.calendarId)?.daysOff.add(row.onDate);
  return calendars;
}

export function loadTimeOff(db: Reader, hairdresserIds: string[], from: string, to: string) {
  return db
    .select({
      hairdresserId: timeOff.hairdresserId,
      fromDate: timeOff.fromDate,
      toDate: timeOff.toDate,
    })
    .from(timeOff)
    .where(
      and(
        inArray(timeOff.hairdresserId, hairdresserIds),
        eq(timeOff.status, 'approved'),
        lte(timeOff.fromDate, to),
        gte(timeOff.toDate, from),
      ),
    );
}

// Live bookings, and the new times proposed for them: both keep the hairdresser busy.
export async function loadBusy(
  db: Reader,
  hairdresserIds: string[],
  range: Period,
  ignoredReservationId?: string,
): Promise<Map<string, Period[]>> {
  const rows = await db
    .select({
      hairdresserId: reservations.hairdresserId,
      startsAt: reservations.startsAt,
      proposedStartsAt: rescheduleProposals.proposedStartsAt,
      durationMinutes: reservations.durationMinutes,
    })
    .from(reservations)
    .leftJoin(rescheduleProposals, eq(rescheduleProposals.reservationId, reservations.id))
    .where(
      and(
        inArray(reservations.hairdresserId, hairdresserIds),
        inArray(reservations.status, ['pending', 'accepted', 'rescheduling']),
        ignoredReservationId ? ne(reservations.id, ignoredReservationId) : undefined,
        lt(
          sql`least(${reservations.startsAt}, ${rescheduleProposals.proposedStartsAt})`,
          new Date(range.end).toISOString(),
        ),
        sql`greatest(${reservations.startsAt}, ${rescheduleProposals.proposedStartsAt})
          + ${reservations.durationMinutes} * interval '1 minute' > ${new Date(range.start).toISOString()}`,
      ),
    );
  const busy = new Map<string, Period[]>();
  for (const row of rows) {
    const periods = busy.get(row.hairdresserId) ?? [];
    for (const at of [row.startsAt, row.proposedStartsAt]) {
      if (!at) continue;
      periods.push({ start: at.getTime(), end: at.getTime() + row.durationMinutes * 60_000 });
    }
    busy.set(row.hairdresserId, periods);
  }
  return busy;
}
