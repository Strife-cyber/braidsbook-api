import { expect, test } from 'vitest';
import { AppError } from '../src/common/errors/app-error.js';
import { formatMoney, minorUnitDigits, moneySchema, toMinor } from '../src/common/money/money.js';

const plainSpaces = (value: string) => value.replace(/[\u00a0\u202f]/g, ' ');

test('moneySchema requires integer minor units and a supported currency', () => {
  expect(moneySchema.safeParse({ amount: 4500, currency: 'XAF' }).success).toBe(true);
  expect(moneySchema.safeParse({ amount: 45.5, currency: 'XAF' }).success).toBe(false);
  expect(moneySchema.safeParse({ amount: 4500, currency: 'GBP' }).success).toBe(false);
  expect(
    moneySchema.safeParse({ amount: Number.MAX_SAFE_INTEGER + 1, currency: 'CAD' }).success,
  ).toBe(false);
});

test('minorUnitDigits follows each currency', () => {
  expect(minorUnitDigits('XAF')).toBe(0);
  expect(minorUnitDigits('CAD')).toBe(2);
  expect(minorUnitDigits('EUR')).toBe(2);
  expect(minorUnitDigits('USD')).toBe(2);
});

test('toMinor parses decimal strings exactly', () => {
  expect(toMinor('45', 'CAD')).toBe(4500);
  expect(toMinor('45.2', 'CAD')).toBe(4520);
  expect(toMinor('45.20', 'CAD')).toBe(4520);
  expect(toMinor('0.05', 'EUR')).toBe(5);
  expect(toMinor(45.2, 'CAD')).toBe(4520);
  expect(toMinor('-45.20', 'CAD')).toBe(-4520);
  expect(toMinor('4500', 'XAF')).toBe(4500);
});

test('toMinor rejects too many decimals, exponent notation and unsafe integers', () => {
  expect(() => toMinor('45.001', 'CAD')).toThrow(AppError);
  expect(() => toMinor('4500.0', 'XAF')).toThrow(AppError);
  expect(() => toMinor(1e-7, 'CAD')).toThrow(AppError);
  expect(() => toMinor('9999999999999999', 'CAD')).toThrow(AppError);

  let error: unknown;
  try {
    toMinor('1.234', 'EUR');
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(AppError);
  if (error instanceof AppError) expect(error.code).toBe('common.validation_failed');
});

test('formatMoney uses fr-FR and en-CA with narrow currency symbols', () => {
  expect(plainSpaces(formatMoney({ amount: 4500, currency: 'XAF' }, 'fr'))).toBe('4 500 FCFA');
  expect(plainSpaces(formatMoney({ amount: 4500, currency: 'CAD' }, 'fr'))).toBe('45,00 $');
  expect(plainSpaces(formatMoney({ amount: 4500, currency: 'EUR' }, 'fr'))).toBe('45,00 €');
  expect(plainSpaces(formatMoney({ amount: 4500, currency: 'CAD' }, 'en'))).toBe('$45.00');
});
