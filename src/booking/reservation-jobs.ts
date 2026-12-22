import { z } from 'zod';
import { defineJob } from '../jobs/job.js';
import type { Setting } from '../settings/settings.service.js';

const reservation = z.object({ reservationId: z.uuid() });

// At the time of the appointment: whoever had to answer did not.
export const expireReservation = defineJob('reservation.expire', reservation);
// Some time after the appointment, when nobody closed it.
export const completeReservation = defineJob('reservation.complete', reservation);

// Carries the time it was planned for, so it says nothing once the appointment has moved.
export const remindAppointment = defineJob(
  'reservation.remind',
  z.object({ reservationId: z.uuid(), startsAt: z.iso.datetime() }),
);

export const reminderHours: Setting<number> = {
  key: 'reservation.reminder_hours',
  value: z.number().int().min(1).max(72),
  fallback: 6,
};

const minutes = z.array(z.number().int().min(1)).max(6);
type Nudges = { request: number[]; acceptedOffer: number[] };
// When to insist, in minutes: a request without an answer, an accepted offer not looked at.
export const nudgeMinutes: Setting<Nudges> = {
  key: 'reservation.nudge_minutes',
  value: z.object({ request: minutes, acceptedOffer: minutes }),
  fallback: { request: [60, 180], acceptedOffer: [10, 20] },
};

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
