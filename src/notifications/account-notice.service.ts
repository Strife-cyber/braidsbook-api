import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { Clock } from '../common/clock/clock.js';
import { moneySchema } from '../common/money/money.js';
import { DB, type Db } from '../db/db.module.js';
import { userProfiles, users } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { defineJob } from '../jobs/job.js';
import { JobService } from '../jobs/jobs.service.js';
import { Mailer } from '../mail/mailer.js';
import { notificationEmail } from '../mail/templates.js';
import { MISSING, type Notice, noticeText } from './account-notice-text.js';
import { DeviceService } from './device.service.js';
import { MODERATION_KINDS } from './moderation-notice-text.js';
import { ORDER_KINDS } from './order-notice-text.js';
import { SALON_KINDS } from './salon-notice-text.js';
import { SERVICE_KINDS } from './service-notice-text.js';
import { TIME_OFF_KINDS } from './time-off-notice-text.js';

const notice: z.ZodType<Notice> = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('welcome'),
    role: z.enum(['client', 'hairdresser', 'salon_owner']),
  }),
  z.object({ kind: z.literal('account_suspended'), days: z.number() }),
  z.object({ kind: z.literal('account_reactivated') }),
  z.object({ kind: z.enum(SALON_KINDS), name: z.string() }),
  z.object({
    kind: z.enum(SERVICE_KINDS),
    name: z.string(),
    service: z.string(),
    reason: z.string(),
  }),
  z.object({
    kind: z.enum(TIME_OFF_KINDS),
    name: z.string(),
    fromDate: z.iso.date(),
    toDate: z.iso.date(),
    reason: z.string(),
  }),
  z.object({
    kind: z.enum(MODERATION_KINDS),
    name: z.string(),
    reason: z.string(),
    days: z.number().nullable(),
  }),
  z.object({
    kind: z.enum(ORDER_KINDS),
    orderId: z.uuid(),
    name: z.string(),
    count: z.number(),
    total: moneySchema,
    isDelivery: z.boolean(),
    reason: z.string(),
    imageUrl: z.string().nullable(),
  }),
  z.object({ kind: z.literal('profile_incomplete'), missing: z.array(z.enum(MISSING)) }),
]);
// One job per channel, so trying a mail again does not push again.
export const sendNotice = defineJob(
  'account.notice',
  z.object({ userId: z.uuid(), channel: z.enum(['push', 'email']), notice }),
);

const TTL_SECONDS = 86_400;

// Messages about the account rather than a booking: pushed and mailed, not kept in the list.
@Injectable()
export class AccountNotices implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly jobs: JobService,
    private readonly devices: DeviceService,
    private readonly mailer: Mailer,
  ) {}

  onModuleInit(): void {
    this.jobs.handle(sendNotice, (job) => this.send(job.userId, job.channel, job.notice));
  }

  async plan(tx: Tx, userId: string, content: Notice, at = this.clock.now()): Promise<void> {
    for (const channel of ['push', 'email'] as const) {
      await this.jobs.schedule(tx, sendNotice, { userId, channel, notice: content }, at);
    }
  }

  // For something that often happens several times in a row. The wait is as long as the stretch in
  // which repeats are dropped, so the message always comes after the last of them.
  async planGrouped(tx: Tx, userId: string, content: Notice, minutes: number): Promise<void> {
    const at = new Date(this.clock.now().getTime() + minutes * 60_000);
    for (const channel of ['push', 'email'] as const) {
      const once = { key: `${userId}:${channel}:${content.kind}`, seconds: minutes * 60 };
      await this.jobs.schedule(tx, sendNotice, { userId, channel, notice: content }, at, once);
    }
  }

  private async send(userId: string, channel: 'push' | 'email', content: Notice): Promise<void> {
    const [user] = await this.db
      .select({
        email: users.email,
        status: users.status,
        suspendedUntil: users.suspendedUntil,
        firstName: userProfiles.firstName,
        language: userProfiles.language,
      })
      .from(users)
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(eq(users.id, userId));
    if (!user || !this.applies(content, user)) return;
    const text = {
      ...noticeText(content, user.language),
      imageUrl: 'imageUrl' in content ? content.imageUrl : null,
    };
    if (channel === 'push') {
      const { kind } = content;
      // Several orders may be under way at once, so one does not replace the news of another.
      const orderId = 'orderId' in content ? content.orderId : null;
      const data = { type: kind, ...(orderId && { orderId }) };
      const push = { ...text, data, tag: orderId ?? kind };
      return this.devices.push(userId, { ...push, ttlSeconds: TTL_SECONDS });
    }
    const mail = notificationEmail(user.language, user.firstName, text);
    // The mail server's own error may hold the address, and a failed job is stored.
    await this.mailer.send({ to: user.email, ...mail }).catch(() => {
      throw new Error(`Could not send the ${content.kind} mail of user ${userId}`);
    });
  }

  // An administrator may have lifted, extended or replaced the suspension in the meantime.
  private applies(
    { kind }: Notice,
    { status, suspendedUntil }: Pick<typeof users.$inferSelect, 'status' | 'suspendedUntil'>,
  ): boolean {
    if (kind === 'moderation_account_blocked') return status === 'blocked';
    if (kind === 'account_suspended' || kind === 'moderation_account_suspended') {
      return status === 'suspended';
    }
    if (kind !== 'account_reactivated' && kind !== 'moderation_account_over') {
      return status === 'active';
    }
    const isOver = suspendedUntil !== null && suspendedUntil <= this.clock.now();
    return status === 'suspended' && isOver;
  }
}
