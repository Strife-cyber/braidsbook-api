import { z } from 'zod';
import { defineJob } from '../jobs/job.js';
import type { Setting } from '../settings/settings.service.js';

const reservation = z.object({ reservationId: z.uuid() });

// At the time of the appointment: whoever had to answer did not.
export const expireReservation = defineJob('reservation.expire', reservation);
// Some time after the appointment, when nobody closed it.
export const completeReservation = defineJob('reservation.complete', reservation);

export const autoCompleteHours: Setting<number> = {
  key: 'reservation.auto_complete_hours',
  value: z.number().int().min(1).max(720),
  fallback: 24,
};

type Penalty = { enabled: boolean; threshold: number; suspensionDays: number };
export const unansweredPenalty: Setting<Penalty> = {
  key: 'penalty.unanswered',
  value: z.object({
    enabled: z.boolean(),
    threshold: z.number().int().min(1),
    suspensionDays: z.number().int().min(1),
  }),
  fallback: { enabled: true, threshold: 3, suspensionDays: 7 },
};
