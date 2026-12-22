import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { z } from 'zod';
import { Clock } from '../common/clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import { notifications, userProfiles } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { defineJob } from '../jobs/job.js';
import { JobService } from '../jobs/jobs.service.js';
import { LiveEvents } from '../realtime/live-events.js';
import { DeviceService } from './device.service.js';
import { NotificationEmail } from './notification-email.service.js';
import { NotificationReader } from './notification-reader.service.js';
import type { NotificationKind } from './notification-text.js';
import { stillMatters } from './still-matters.js';

export const pushNotification = defineJob(
  'notification.push',
  z.object({ notificationId: z.uuid(), isNudge: z.boolean().optional() }),
);

const DAY_SECONDS = 86_400;
// An offer is worth nothing once the search is over.
const TTL_SECONDS: Partial<Record<NotificationKind, number>> = { offer_received: 2400 };

@Injectable()
export class NotificationService implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly jobs: JobService,
    private readonly reader: NotificationReader,
    private readonly devices: DeviceService,
    private readonly live: LiveEvents,
    private readonly emails: NotificationEmail,
  ) {}

  onModuleInit(): void {
    this.jobs.handle(pushNotification, (job) => this.push(job.notificationId, job.isNudge));
  }

  // Saved with the change it is about, and so are its push and its email: never one without the
  // other. At the `nudges` times the same push comes again, if it is still needed.
  async tell(
    tx: Tx,
    people: string[],
    kind: NotificationKind,
    reservationId: string,
    nudges: Date[] = [],
  ): Promise<void> {
    if (people.length === 0) return;
    const createdAt = this.clock.now();
    const rows = [...new Set(people)].map((userId) => ({
      id: uuidv7(),
      userId,
      kind,
      reservationId,
      createdAt,
    }));
    await tx.insert(notifications).values(rows);
    for (const { id } of rows) {
      await this.jobs.schedule(tx, pushNotification, { notificationId: id }, createdAt);
      await this.emails.plan(tx, id, kind);
      for (const at of nudges) {
        const nudge = { notificationId: id, isNudge: true };
        await this.jobs.schedule(tx, pushNotification, nudge, at);
      }
    }
  }

  private async push(notificationId: string, isNudge = false): Promise<void> {
    const [row] = await this.db
      .select({ notification: notifications, language: userProfiles.language })
      .from(notifications)
      .innerJoin(userProfiles, eq(userProfiles.userId, notifications.userId))
      .where(eq(notifications.id, notificationId));
    if (!row) return;
    const { userId, kind, reservationId, createdAt, readAt } = row.notification;
    // A request that was read still waits for its answer.
    if (readAt && !(isNudge && kind === 'appointment_requested')) return;
    const ttlSeconds = TTL_SECONDS[kind] ?? DAY_SECONDS;
    const now = this.clock.now();
    if (now.getTime() - createdAt.getTime() > ttlSeconds * 1000) return;
    if (!(await stillMatters(this.db, row.notification, now))) return;
    const [shown] = await this.reader.present([row.notification], row.language);
    if (!shown) return;
    if (!isNudge) this.live.send([userId], 'notification:new', shown);
    await this.devices.push(userId, {
      title: shown.title,
      body: shown.body,
      imageUrl: shown.imageUrl,
      data: { type: kind, notificationId, reservationId },
      tag: notificationId,
      ttlSeconds,
    });
  }
}
