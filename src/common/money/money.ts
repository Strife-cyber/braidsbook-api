import { z } from 'zod';
import { AppError } from '../errors/app-error.js';
import type { Language } from '../i18n/language.js';

export type Currency = 'XAF' | 'CAD' | 'EUR' | 'USD';
export type Money = { amount: number; currency: Currency };

export const moneySchema = z
  .object({
    amount: z.number().int(),
    currency: z.enum(['XAF', 'CAD', 'EUR', 'USD']).meta({ id: 'Currency' }),
  })
  .meta({ id: 'MoneyDto' });

// A check, not another shape: the app has one money type for what it reads and what it sends.
export const moneyFrom = (minimum: number) =>
  moneySchema.superRefine(
    (money, ctx) => {
      if (typeof money?.amount !== 'number' || money.amount >= minimum) return;
      ctx.addIssue({
        code: 'too_small',
        origin: 'number',
        minimum,
        inclusive: true,
        path: ['amount'],
      });
    },
    // Also when the currency is wrong, so every wrong field is reported at once.
    { when: () => true },
  );

const MINOR_UNIT_DIGITS = { XAF: 0, CAD: 2, EUR: 2, USD: 2 } as const;
const LOCALES: Record<Language, string> = { fr: 'fr-FR', en: 'en-CA' };

export function minorUnitDigits(currency: Currency): number {
  return MINOR_UNIT_DIGITS[currency];
}

function invalidAmount(): never {
  throw new AppError('common.validation_failed', { field: 'amount' });
}

export function toMinor(decimal: string | number, currency: Currency): number {
  if (typeof decimal === 'number' && !Number.isFinite(decimal)) invalidAmount();
  const text = typeof decimal === 'number' ? decimal.toString() : decimal.trim();
  const negative = text.startsWith('-');
  const unsigned = negative ? text.slice(1) : text;
  if (!/^\d+(?:\.\d+)?$/.test(unsigned)) invalidAmount();

  const parts = unsigned.split('.');
  const whole = parts[0] ?? '0';
  const fraction = parts[1] ?? '';
  const digits = minorUnitDigits(currency);
  if (fraction.length > digits) invalidAmount();

  const minor = Number.parseInt(`${whole}${fraction.padEnd(digits, '0')}`, 10);
  if (!Number.isSafeInteger(minor)) invalidAmount();
  if (minor === 0) return 0;
  return negative ? -minor : minor;
}

export function formatMoney(money: Money, language: Language): string {
  const digits = minorUnitDigits(money.currency);
  return new Intl.NumberFormat(LOCALES[language], {
    style: 'currency',
    currency: money.currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(money.amount / 10 ** digits);
}
