import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, inArray, ne, or } from 'drizzle-orm';
import { Clock } from '../common/clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import { devices } from '../db/schema/index.js';
import type { DeviceDto } from './notification.contracts.js';
import { type Push, PushSender } from './push-sender.js';

@Injectable()
export class DeviceService {
  private readonly logger = new Logger(DeviceService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly sender: PushSender,
  ) {}

  // A phone belongs to whoever signed in on it last: it leaves the previous person's devices, so
  // they never get each other's notifications.
  async register(userId: string, { deviceId, platform, pushToken }: DeviceDto): Promise<void> {
    const updatedAt = this.clock.now();
    await this.db.transaction(async (tx) => {
      await tx
        .delete(devices)
        .where(
          and(
            or(eq(devices.pushToken, pushToken), eq(devices.deviceId, deviceId)),
            or(ne(devices.userId, userId), ne(devices.deviceId, deviceId)),
          ),
        );
      await tx
        .insert(devices)
        .values({ userId, deviceId, platform, pushToken, updatedAt })
        .onConflictDoUpdate({
          target: [devices.userId, devices.deviceId],
          set: { platform, pushToken, updatedAt },
        });
    });
  }

  async remove(userId: string, deviceId: string): Promise<void> {
    await this.db
      .delete(devices)
      .where(and(eq(devices.userId, userId), eq(devices.deviceId, deviceId)));
  }

  // Throws if a phone could not be reached for now; the job then runs again, and the tag makes the
  // second push replace the first on the phones that already had it.
  async push(userId: string, push: Push): Promise<void> {
    const rows = await this.db
      .select({ token: devices.pushToken })
      .from(devices)
      .where(eq(devices.userId, userId));
    const results = await Promise.allSettled(
      rows.map(({ token }) => this.sender.send(token, push)),
    );
    const dead = rows.filter((_, index) => {
      const result = results[index];
      return result?.status === 'fulfilled' && result.value === 'dead_token';
    });
    if (dead.length > 0) {
      const tokens = dead.map((row) => row.token);
      await this.db.delete(devices).where(inArray(devices.pushToken, tokens));
    }
    if (results.some((result) => result.status === 'fulfilled' && result.value === 'refused')) {
      this.logger.error(`Firebase refused a push to user ${userId} as invalid`);
    }
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) {
      this.logger.warn(`A push to user ${userId} failed and will be tried again`);
      throw failed.reason;
    }
  }
}
