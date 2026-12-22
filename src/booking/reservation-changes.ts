import type { notificationKind, reservationStatus } from '../db/schema/index.js';

export type Status = (typeof reservationStatus.enumValues)[number];
// The hairdresser and the owner of the salon act for the same side.
export type Side = 'client' | 'professional';

type Change = {
  by: Side[];
  from: Status[];
  to: Status;
  // Relative to the start of the appointment; left out when it does not matter.
  when?: 'before' | 'after';
  tells: (typeof notificationKind.enumValues)[number] | null;
};

export const CHANGES = {
  accept: {
    by: ['professional'],
    from: ['pending'],
    to: 'accepted',
    when: 'before',
    tells: 'appointment_accepted',
  },
  refuse: {
    by: ['professional'],
    from: ['pending'],
    to: 'refused',
    tells: 'appointment_refused',
  },
  cancel: {
    by: ['client', 'professional'],
    from: ['pending', 'accepted', 'rescheduling'],
    to: 'cancelled',
    tells: 'appointment_cancelled',
  },
  complete: {
    by: ['professional'],
    from: ['accepted'],
    to: 'completed',
    when: 'after',
    tells: 'service_ended',
  },
  noShow: {
    by: ['professional'],
    from: ['accepted'],
    to: 'no_show',
    when: 'after',
    tells: null,
  },
  // A new proposal replaces the one still waiting for an answer.
  propose: {
    by: ['professional'],
    from: ['accepted', 'rescheduling'],
    to: 'rescheduling',
    tells: 'reschedule_proposed',
  },
  acceptProposal: {
    by: ['client'],
    from: ['rescheduling'],
    to: 'accepted',
    tells: 'appointment_accepted',
  },
  refuseProposal: {
    by: ['client'],
    from: ['rescheduling'],
    to: 'refused',
    tells: 'appointment_refused',
  },
} as const satisfies Record<string, Change>;

export type ChangeName = keyof typeof CHANGES;
export const changeRule = (name: ChangeName): Change => CHANGES[name];
