import { Injectable } from '@nestjs/common';
import { uuidv7 } from 'uuidv7';
import { Clock } from '../common/clock/clock.js';
import { conversationParticipants, conversations, reservations } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { JobService } from '../jobs/jobs.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { autoCompleteHours, completeReservation } from './reservation-jobs.js';

export type ReservationRow = typeof reservations.$inferSelect;
type NewReservation = Omit<typeof reservations.$inferInsert, 'id' | 'createdAt'>;

@Injectable()
export class ReservationWriter {
  constructor(
    private readonly clock: Clock,
    private readonly jobs: JobService,
    private readonly settings: SettingsService,
  ) {}

  // A reservation always has its chat.
  async add(tx: Tx, input: NewReservation): Promise<ReservationRow> {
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
      .values([input.clientId, input.hairdresserId].map((userId) => ({ conversationId, userId })));
    return reservation;
  }

  async planCompletion(tx: Tx, reservationId: string, startsAt: Date): Promise<void> {
    const hours = await this.settings.get(autoCompleteHours, tx);
    const at = new Date(startsAt.getTime() + hours * 3_600_000);
    await this.jobs.schedule(tx, completeReservation, { reservationId }, at);
  }
}
