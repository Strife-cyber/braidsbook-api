import { createHmac, randomInt } from 'node:crypto';

// No 0 and O, no 1, I and L, for whoever has to read one out.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LENGTH = 8;

export const newInvitationCode = () =>
  Array.from({ length: LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join('');

export const hashInvitationCode = (secret: string, code: string) =>
  createHmac('sha256', secret).update(`email_invitation:${code}`).digest('hex');
