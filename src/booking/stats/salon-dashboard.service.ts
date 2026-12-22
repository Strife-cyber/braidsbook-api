import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { dateIn, wallClockIn } from '../../availability/free-times.js';
import type { RosterDto } from '../../availability/roster.contracts.js';
import { RosterService } from '../../availability/roster.service.js';
import { Clock } from '../../common/clock/clock.js';
import { AppError } from '../../common/errors/app-error.js';
import { DB, type Db } from '../../db/db.module.js';
import { reservations } from '../../db/schema/index.js';
import { SalonAccessService } from '../../professionals/salon-access.service.js';
import { ReservationReader } from '../reservation-reader.service.js';
import type { HAIRDRESSER_STATES, SalonDashboardDto } from './salon-stats.contracts.js';
import {
  dailyActivity,
  firstVisits,
  memberCount,
  revenueByHairdresser,
  settingOf,
} from './salon-stats.queries.js';
import { countByStatus, ratingIn, within } from './stats.queries.js';
import { midnightIn, type Setting, statusTotals } from './stats-numbers.js';
import { addDays, periodAround } from './stats-period.js';

const UPCOMING = 10;

type Live = Awaited<ReturnType<ReservationReader['rows']>>;
type Shift = RosterDto['days'][number]['entries'][number]['shifts'][number];

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

// The owner's first screen: how today goes, compared with other days.
@Injectable()
export class SalonDashboardService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly access: SalonAccessService,
    private readonly roster: RosterService,
    private readonly reader: ReservationReader,
  ) {}

  async read(ownerId: string, salonId: string): Promise<SalonDashboardDto> {
    await this.access.requireOwner(ownerId, salonId);
    const place = await settingOf(this.db, salonId);
    if (!place) throw new AppError('common.not_found');
    const setting = { ...place, now: this.clock.now() };
    const date = dateIn(setting.timezone, setting.now.getTime());
    const midnight = midnightIn(setting.timezone);
    const today = { from: midnight(date), until: midnight(addDays(date, 1)) };
    const scope = eq(reservations.salonId, salonId);
    const [activity, statuses, rating, members, earned, roster, live] = await Promise.all([
      this.activity(salonId, setting, date),
      countByStatus(this.db, scope, today),
      ratingIn(this.db, scope),
      memberCount(this.db, salonId),
      revenueByHairdresser(this.db, scope, setting, today),
      this.roster.read(ownerId, salonId, { from: date, to: date }),
      this.reader
        .rows(
          and(
            scope,
            within(today),
            inArray(reservations.status, ['pending', 'accepted', 'rescheduling']),
          ),
        )
        .orderBy(asc(reservations.startsAt), asc(reservations.id)),
    ]);
    const entries = roster.days[0]?.entries ?? [];
    const upcoming = live.filter((row) => row.startsAt > setting.now);
    const { today: ofToday, expected, ...others } = activity;
    return {
      date,
      timezone: setting.timezone,
      today: {
        ...ofToday,
        byStatus: statusTotals(statuses).byStatus,
        expectedRevenue: { amount: expected, currency: setting.currency },
        workingMinutes: sum(entries.map((entry) => entry.workingMinutes)),
        bookedMinutes: sum(entries.map((entry) => entry.bookedMinutes)),
      },
      ...others,
      rating,
      team: { active: roster.hairdressers.length, total: members },
      hairdressers: roster.hairdressers.map((person) => {
        const entry = entries.find((one) => one.hairdresserId === person.id);
        const mine = live.filter((row) => row.hairdresser.id === person.id);
        const next = mine.find((row) => row.startsAt > setting.now);
        const revenue = earned.find((row) => row.hairdresserId === person.id)?.revenue ?? 0;
        return {
          ...person,
          state: entry?.isAway ? 'away' : stateNow(setting, date, mine, entry?.shifts ?? []),
          reservations: entry?.bookings ?? 0,
          revenue: { amount: revenue, currency: setting.currency },
          next: next
            ? {
                startsAt: next.startsAt.toISOString(),
                clientName: `${next.client.firstName} ${next.client.lastName}`.trim(),
              }
            : null,
        };
      }),
      upcoming: await this.reader.present(upcoming.slice(0, UPCOMING)),
    };
  }

  // One read of the days that matter, added up for each stretch of time.
  private async activity(salonId: string, setting: Setting, today: string) {
    const scope = eq(reservations.salonId, salonId);
    const [week, month] = [periodAround('week', today), periodAround('month', today)];
    const [yesterday, lastWeek, tomorrow] = [-1, -7, 1].map((days) => addDays(today, days)) as [
      string,
      string,
      string,
    ];
    const midnight = midnightIn(setting.timezone);
    const first = [week.from, month.from, lastWeek].toSorted()[0] ?? today;
    const last = [week.next, month.next].toSorted()[1] ?? tomorrow;
    const range = { from: midnight(first), until: midnight(last) };
    const [days, visits] = await Promise.all([
      dailyActivity(this.db, scope, setting, range),
      firstVisits(this.db, scope, setting),
    ]);
    const between = (from: string, next: string) => {
      const inside = <T extends { date: string }>(rows: T[]) =>
        rows.filter((row) => from <= row.date && row.date < next);
      return {
        reservations: sum(inside(days).map((day) => day.reservations)),
        revenue: {
          amount: sum(inside(days).map((day) => day.revenue)),
          currency: setting.currency,
        },
        newClients: sum(inside(visits).map((day) => day.clients)),
      };
    };
    return {
      today: between(today, tomorrow),
      expected: days.find((day) => day.date === today)?.expected ?? 0,
      yesterday: between(yesterday, today),
      sameDayLastWeek: between(lastWeek, addDays(lastWeek, 1)),
      week: between(week.from, week.next),
      month: between(month.from, month.next),
      clients: sum(visits.map((day) => day.clients)),
    };
  }
}

function stateNow(
  { timezone, now }: Setting,
  date: string,
  live: Live,
  shifts: Shift[],
): (typeof HAIRDRESSER_STATES)[number] {
  const time = now.getTime();
  const isBusy = live.some((row) => {
    const start = row.startsAt.getTime();
    return (
      row.status === 'accepted' && start <= time && time < start + row.durationMinutes * 60_000
    );
  });
  if (isBusy) return 'busy';
  const at = wallClockIn(timezone);
  const isWorking = shifts.some(
    ({ startTime, endTime }) =>
      at(date, minutesOf(startTime)) <= time && time < at(date, minutesOf(endTime)),
  );
  return isWorking ? 'available' : 'off';
}
