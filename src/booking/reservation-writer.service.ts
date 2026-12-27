import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { Clock } from '../common/clock/clock.js';
import {
  conversationParticipants,
  conversations,
  reservations,
  salons,
} from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { keepAccounts } from '../identity/account-lock.js';
import { JobService } from '../jobs/jobs.service.js';
import { QuietHours } from '../notifications/quiet-hours.service.js';
import { SettingsService } from '../settings/settings.service.js';
import {
  autoCompleteHours,
  completeReservation,
  remindAppointment,
  reminderHours,
} from './reservation-jobs.js';

export type ReservationRow = typeof reservations.$inferSelect;
type NewReservation = Omit<typeof reservations.$inferInsert, 'id' | 'createdAt'>;

@Injectable()
export class ReservationWriter {
  constructor(
    private readonly clock: Clock,
    private readonly jobs: JobService,
    private readonly settings: SettingsService,
    private readonly quiet: QuietHours,
  ) {}

  // A reservation always has its chat, with the salon owner in it when it is at a salon.
  async add(tx: Tx, input: NewReservation): Promise<ReservationRow> {
    const people = new Set([input.clientId, input.hairdresserId]);
    if (input.salonId) {
      const [salon] = await tx
        .select({ ownerId: salons.ownerId })
        .from(salons)
        .where(eq(salons.id, input.salonId));
      if (salon) people.add(salon.ownerId);
    }
    await keepAccounts(tx, input.clientId, [...people]);
    const createdAt = this.clock.now();
    const [reservation] = await tx
      .insert(reservations)
      .values({ ...input, id: uuidv7(), createdAt })
      .returning();
    if (!reservation) throw new Error('The reservation was not saved');
    const conversationId = uuidv7();
    await tx
      .insert(conversations)
      .values({ id: conversationId, reservationId: reservation.id, createdAt });
    await tx
      .insert(conversationParticipants)
      .values([...people].map((userId) => ({ conversationId, userId })));
    return reservation;
  }

  // What follows once both sides agree: a reminder, then the end if nobody closes it.
  async planAppointment(
    tx: Tx,
    { id: reservationId, startsAt, placeId }: Pick<ReservationRow, 'id' | 'startsAt' | 'placeId'>,
  ): Promise<void> {
    const before = await this.settings.get(reminderHours, tx);
    const usual = new Date(startsAt.getTime() - before * 3_600_000);
    const remindAt = await this.quiet.orEveningBefore(tx, usual, placeId);
    // Agreed later than that: the confirmation is reminder enough.
    if (remindAt > this.clock.now()) {
      const data = { reservationId, startsAt: startsAt.toISOString() };
      await this.jobs.schedule(tx, remindAppointment, data, remindAt);
    }
    const hours = await this.settings.get(autoCompleteHours, tx);
    const at = new Date(startsAt.getTime() + hours * 3_600_000);
    await this.jobs.schedule(tx, completeReservation, { reservationId }, at);
  }
}
