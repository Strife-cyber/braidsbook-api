import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray, lt, notExists, sql } from 'drizzle-orm';
import { z } from 'zod';
import { Clock } from '../common/clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import {
  calendarSpecialHours,
  calendarWeeklyHours,
  hairdresserPhotos,
  hairdresserServices,
  hairdressers,
  profileReminders,
  salonMembers,
  userProfiles,
  users,
} from '../db/schema/index.js';
import { defineJob } from '../jobs/job.js';
import { JobService } from '../jobs/jobs.service.js';
import { AccountNotices } from '../notifications/account-notice.service.js';
import type { Missing } from '../notifications/account-notice-text.js';
import { type Setting, SettingsService } from '../settings/settings.service.js';

export const remindProfiles = defineJob('profile.remind', z.object({}));

type Pace = { everyDays: number; max: number; firstAfterDays: number };
export const profileReminderPace: Setting<Pace> = {
  key: 'profile.reminders',
  value: z.object({
    everyDays: z.number().int().min(1),
    max: z.number().int().min(0),
    firstAfterDays: z.number().int().min(0),
  }),
  fallback: { everyDays: 21, max: 5, firstAfterDays: 2 },
};
const MONDAY_MORNING = '0 9 * * 1';
const DAY_MS = 86_400_000;

// Reminds independent hairdressers of what their profile lacks. A complete profile starts the
// count again, because it can become incomplete later.
@Injectable()
export class ProfileReminder implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly jobs: JobService,
    private readonly settings: SettingsService,
    private readonly notices: AccountNotices,
  ) {}

  onModuleInit(): void {
    this.jobs.handle(remindProfiles, () => this.run());
    this.jobs.repeat(remindProfiles, MONDAY_MORNING);
  }

  private async run(): Promise<void> {
    const pace = await this.settings.get(profileReminderPace);
    const now = this.clock.now();
    const latest = new Date(now.getTime() - pace.everyDays * DAY_MS);
    const profiles = await this.profiles(new Date(now.getTime() - pace.firstAfterDays * DAY_MS));
    const complete = profiles.filter((one) => one.missing.length === 0 && one.lastSentAt);
    if (complete.length > 0) {
      const ids = complete.map((one) => one.userId);
      await this.db.delete(profileReminders).where(inArray(profileReminders.userId, ids));
    }
    for (const { userId, missing, sentCount, lastSentAt } of profiles) {
      if (missing.length === 0 || (sentCount ?? 0) >= pace.max) continue;
      if (lastSentAt && lastSentAt > latest) continue;
      await this.remind(userId, missing, now, latest);
    }
  }

  // Counted with the message it is about; nothing is sent if another run was faster.
  private async remind(userId: string, missing: Missing[], now: Date, latest: Date) {
    await this.db.transaction(async (tx) => {
      const counted = await tx
        .insert(profileReminders)
        .values({ userId, sentCount: 1, lastSentAt: now })
        .onConflictDoUpdate({
          target: profileReminders.userId,
          set: { sentCount: sql`${profileReminders.sentCount} + 1`, lastSentAt: now },
          setWhere: sql`${profileReminders.lastSentAt} <= ${latest.toISOString()}`,
        })
        .returning({ userId: profileReminders.userId });
      if (counted.length > 0) {
        await this.notices.plan(tx, userId, { kind: 'profile_incomplete', missing });
      }
    });
  }

  // A salon looks after the services and hours of its team, so its members are left out.
  private async profiles(registeredBefore: Date) {
    const has = (table: typeof hairdresserServices | typeof hairdresserPhotos) =>
      sql<boolean>`EXISTS (SELECT 1 FROM ${table} WHERE ${table.hairdresserId} = ${hairdressers.userId})`;
    const hasHours = (table: typeof calendarWeeklyHours | typeof calendarSpecialHours) =>
      sql<boolean>`EXISTS (SELECT 1 FROM ${table} WHERE ${table.calendarId} = ${hairdressers.calendarId})`;
    const rows = await this.db
      .select({
        userId: hairdressers.userId,
        picture: sql<boolean>`${userProfiles.avatarFileId} IS NOT NULL`,
        services: has(hairdresserServices),
        gallery: has(hairdresserPhotos),
        hours: sql<boolean>`${hasHours(calendarWeeklyHours)} OR ${hasHours(calendarSpecialHours)}`,
        sentCount: profileReminders.sentCount,
        lastSentAt: profileReminders.lastSentAt,
      })
      .from(hairdressers)
      .innerJoin(users, eq(users.id, hairdressers.userId))
      .innerJoin(userProfiles, eq(userProfiles.userId, hairdressers.userId))
      .leftJoin(profileReminders, eq(profileReminders.userId, hairdressers.userId))
      .where(
        and(
          eq(users.status, 'active'),
          lt(users.createdAt, registeredBefore),
          notExists(
            this.db
              .select({ one: sql`1` })
              .from(salonMembers)
              .where(
                and(
                  eq(salonMembers.hairdresserId, hairdressers.userId),
                  eq(salonMembers.status, 'active'),
                ),
              ),
          ),
        ),
      );
    return rows.map(({ userId, sentCount, lastSentAt, ...done }) => ({
      userId,
      sentCount,
      lastSentAt,
      missing: (['picture', 'services', 'hours', 'gallery'] as const).filter((part) => !done[part]),
    }));
  }
}
