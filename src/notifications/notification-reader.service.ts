import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, inArray, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import type { Language } from '../common/i18n/language.js';
import { makePage, type PaginationQuery } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import {
  hairstyles,
  notifications,
  places,
  rescheduleProposals,
  reservationCancellations,
  reservations,
  userProfiles,
} from '../db/schema/index.js';
import type { Notification, NotificationPageDto } from './notification.contracts.js';
import { notificationText } from './notification-text.js';

const client = alias(userProfiles, 'client');
const hairdresser = alias(userProfiles, 'hairdresser');

// The text is not stored: it is written on reading, in the reader's language and with the facts
// of the booking as they are now. Everything here is about the caller's own notifications.
@Injectable()
export class NotificationReader {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  async list(
    userId: string,
    language: Language,
    page: PaginationQuery,
  ): Promise<NotificationPageDto> {
    const where = eq(notifications.userId, userId);
    const [rows, [counted]] = await Promise.all([
      this.db
        .select()
        .from(notifications)
        .where(where)
        .orderBy(desc(notifications.createdAt), desc(notifications.id))
        .offset(page.offset)
        .limit(page.limit),
      this.db.select({ total: count() }).from(notifications).where(where),
    ]);
    return makePage(await this.present(rows, language), counted?.total ?? 0, page);
  }

  async unread(userId: string): Promise<number> {
    const [row] = await this.db
      .select({ total: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
    return row?.total ?? 0;
  }

  // Reading twice keeps the first time.
  async markRead(userId: string, notificationId: string): Promise<void> {
    const own = and(eq(notifications.id, notificationId), eq(notifications.userId, userId));
    const [found] = await this.db.select({ id: notifications.id }).from(notifications).where(own);
    if (!found) throw new AppError('common.not_found');
    await this.db
      .update(notifications)
      .set({ readAt: this.clock.now() })
      .where(and(own, isNull(notifications.readAt)));
  }

  async markAllRead(userId: string): Promise<void> {
    await this.db
      .update(notifications)
      .set({ readAt: this.clock.now() })
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  }

  async remove(userId: string, notificationId: string): Promise<void> {
    const removed = await this.db
      .delete(notifications)
      .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)))
      .returning({ id: notifications.id });
    if (removed.length === 0) throw new AppError('common.not_found');
  }

  async removeAll(userId: string): Promise<void> {
    await this.db.delete(notifications).where(eq(notifications.userId, userId));
  }

  async present(
    rows: (typeof notifications.$inferSelect)[],
    language: Language,
  ): Promise<Notification[]> {
    if (rows.length === 0) return [];
    const bookings = await this.bookings([...new Set(rows.map((row) => row.reservationId))]);
    return rows.flatMap(({ userId, createdAt, readAt, ...row }) => {
      const booking = bookings.find((one) => one.id === row.reservationId);
      if (!booking) return [];
      const { clientId, cancelledAt, cancelledBy, ...facts } = booking;
      const text = notificationText(row.kind, language, {
        ...facts,
        isClient: userId === clientId,
        isUnanswered: cancelledAt !== null && cancelledBy === null,
      });
      return {
        ...row,
        ...text,
        createdAt: createdAt.toISOString(),
        readAt: readAt?.toISOString() ?? null,
      };
    });
  }

  private bookings(ids: string[]) {
    return this.db
      .select({
        id: reservations.id,
        clientId: reservations.clientId,
        clientName: client.firstName,
        hairdresserName: hairdresser.firstName,
        hairstyle: hairstyles.name,
        startsAt: reservations.startsAt,
        proposedStartsAt: rescheduleProposals.proposedStartsAt,
        timezone: places.timezone,
        cancelledAt: reservationCancellations.cancelledAt,
        cancelledBy: reservationCancellations.cancelledBy,
      })
      .from(reservations)
      .innerJoin(client, eq(client.userId, reservations.clientId))
      .innerJoin(hairdresser, eq(hairdresser.userId, reservations.hairdresserId))
      .innerJoin(hairstyles, eq(hairstyles.id, reservations.hairstyleId))
      .innerJoin(places, eq(places.id, reservations.placeId))
      .leftJoin(rescheduleProposals, eq(rescheduleProposals.reservationId, reservations.id))
      .leftJoin(
        reservationCancellations,
        eq(reservationCancellations.reservationId, reservations.id),
      )
      .where(inArray(reservations.id, ids));
  }
}
