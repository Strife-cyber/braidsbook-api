import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { Clock } from '../common/clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import { notifications, userProfiles, users } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { defineJob } from '../jobs/job.js';
import { JobService } from '../jobs/jobs.service.js';
import { Mailer } from '../mail/mailer.js';
import { notificationEmail } from '../mail/templates.js';
import { NotificationReader } from './notification-reader.service.js';
import type { NotificationKind } from './notification-text.js';
import { stillMatters } from './still-matters.js';

export const emailNotification = defineJob(
  'notification.email',
  z.object({ notificationId: z.uuid() }),
);

// Minutes to wait. Kinds left out are only pushed: they are about the next few minutes.
const EMAIL_AFTER: Partial<Record<NotificationKind, number>> = {
  appointment_requested: 0,
  appointment_accepted: 0,
  appointment_refused: 0,
  appointment_cancelled: 0,
  appointment_reminder: 0,
  reschedule_proposed: 0,
  service_ended: 0,
  offer_chosen: 0,
  // Only for whoever did not see the push.
  offer_received: 10,
};
const MAX_AGE_MS = 86_400_000;

@Injectable()
export class NotificationEmail implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly jobs: JobService,
    private readonly reader: NotificationReader,
    private readonly mailer: Mailer,
  ) {}

  onModuleInit(): void {
    this.jobs.handle(emailNotification, ({ notificationId }) => this.send(notificationId));
  }

  async plan(tx: Tx, notificationId: string, kind: NotificationKind): Promise<void> {
    const minutes = EMAIL_AFTER[kind];
    if (minutes === undefined) return;
    const at = new Date(this.clock.now().getTime() + minutes * 60_000);
    await this.jobs.schedule(tx, emailNotification, { notificationId }, at);
  }

  private async send(notificationId: string): Promise<void> {
    const [row] = await this.db
      .select({
        notification: notifications,
        email: users.email,
        isVerified: users.emailVerified,
        firstName: userProfiles.firstName,
        language: userProfiles.language,
      })
      .from(notifications)
      .innerJoin(users, eq(users.id, notifications.userId))
      .innerJoin(userProfiles, eq(userProfiles.userId, notifications.userId))
      .where(eq(notifications.id, notificationId));
    if (!row) return;
    const { notification, email, firstName, language } = row;
    const now = this.clock.now();
    if (now.getTime() - notification.createdAt.getTime() > MAX_AGE_MS) return;
    // An offer is not about their own booking, so it never goes to an address nobody confirmed.
    if (notification.kind === 'offer_received' && !row.isVerified) return;
    if (!(await stillMatters(this.db, notification, now))) return;
    const [shown] = await this.reader.present([notification], language);
    if (!shown) return;
    const content = notificationEmail(language, firstName, shown);
    // The mail server's own error may hold the address, and a failed job is stored.
    await this.mailer.send({ to: email, ...content }).catch(() => {
      throw new Error(`Could not send the mail of notification ${notificationId}`);
    });
  }
}
