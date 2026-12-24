import { expect, test } from 'vitest';
import { nameFromEmail } from '../src/identity/name-from-email.js';

test.each([
  ['ines.martin@example.com', 'Ines'],
  ['inès_m@example.com', 'Inès'],
  ['88awa@example.com', 'Awa'],
  ['237650000000@example.com', '237650000000'],
])('%s is called %s', (email, name) => {
  expect(nameFromEmail(email)).toBe(name);
});
