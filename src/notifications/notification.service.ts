import { Injectable } from '@nestjs/common';
import { uuidv7 } from 'uuidv7';
import { Clock } from '../common/clock/clock.js';
import { type notificationKind, notifications } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';

export type NotificationKind = (typeof notificationKind.enumValues)[number];

@Injectable()
export class NotificationService {
  constructor(private readonly clock: Clock) {}

  // Saved with the change it is about.
  async tell(
    tx: Tx,
    people: string[],
    kind: NotificationKind,
    reservationId: string,
  ): Promise<void> {
    if (people.length === 0) return;
    const createdAt = this.clock.now();
    await tx
      .insert(notifications)
      .values(people.map((userId) => ({ id: uuidv7(), userId, kind, reservationId, createdAt })));
  }
}
