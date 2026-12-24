import { createHmac, randomInt } from 'node:crypto';

// No 0 and O, no 1, I and L: people type it from a mail.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LENGTH = 8;

export const newInvitationCode = () =>
  Array.from({ length: LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join('');

/** ABCDEFGH, as ABCD-EFGH. */
export const readableCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

export const hashInvitationCode = (secret: string, code: string) =>
  createHmac('sha256', secret).update(`email_invitation:${code}`).digest('hex');
