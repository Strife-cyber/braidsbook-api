import 'reflect-metadata';
import type { FastifyRequest } from 'fastify';
import { afterEach, expect, test, vi } from 'vitest';
import { FixedClock, SystemClock } from '../src/common/clock/clock.js';
import { en } from '../src/common/i18n/en.js';
import { fr } from '../src/common/i18n/fr.js';
import {
  languageOfRequest,
  REQUEST_PROFILE_LANGUAGE,
} from '../src/common/i18n/request-language.js';
import { resolveLanguage } from '../src/common/i18n/resolve-language.js';
import { translate } from '../src/common/i18n/translate.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

test('the English catalog has exactly the French keys', () => {
  expect(Object.keys(en).sort()).toEqual(Object.keys(fr).sort());
});

test('translate interpolates named parameters', () => {
  expect(translate('en', 'validation.field_invalid', { field: 'email' })).toBe(
    'The field email is invalid.',
  );
  expect(translate('fr', 'validation.field_invalid', { field: 'email' })).toBe(
    'Le champ email est invalide.',
  );
});

test('translate reports a missing parameter in tests but leaves it in production', () => {
  vi.stubEnv('NODE_ENV', 'test');
  expect(() => translate('en', 'validation.field_invalid')).toThrow(
    'Missing translation parameter "field"',
  );

  vi.stubEnv('NODE_ENV', 'production');
  expect(translate('en', 'validation.field_invalid')).toBe('The field {field} is invalid.');
});

test('resolveLanguage uses the profile, then weighted Accept-Language, then French', () => {
  expect(resolveLanguage({ profileLanguage: 'en', acceptLanguage: 'fr' })).toBe('en');
  expect(resolveLanguage({ acceptLanguage: 'en-CA;q=0.8,fr;q=0.9' })).toBe('fr');
  expect(resolveLanguage({ acceptLanguage: 'fr-CA;q=0.7,en-US;q=0.9' })).toBe('en');
  expect(resolveLanguage({ acceptLanguage: 'de-DE,es;q=0.9' })).toBe('fr');
  expect(resolveLanguage({})).toBe('fr');
});

test('languageOfRequest leaves a profile-language hook for authentication', () => {
  const request = {
    headers: { 'accept-language': 'en-CA' },
    [REQUEST_PROFILE_LANGUAGE]: 'fr' as const,
  } as unknown as FastifyRequest;
  expect(languageOfRequest(request)).toBe('fr');
});

test('SystemClock returns the current time', () => {
  const clock = new SystemClock();
  expect(Math.abs(clock.now().getTime() - Date.now())).toBeLessThan(1_000);
});

test('FixedClock can be set and advanced, and its dates cannot be mutated outside', () => {
  const clock = new FixedClock(new Date('2026-01-01T00:00:00Z'));
  clock.advance(60_000);
  expect(clock.now().toISOString()).toBe('2026-01-01T00:01:00.000Z');

  clock.setNow(new Date('2027-02-03T04:05:06Z'));
  expect(clock.now().toISOString()).toBe('2027-02-03T04:05:06.000Z');

  const exposed = clock.now();
  exposed.setUTCFullYear(2000);
  expect(clock.now().toISOString()).toBe('2027-02-03T04:05:06.000Z');
});
