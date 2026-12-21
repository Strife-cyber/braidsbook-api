import { z } from 'zod';
import type { Language } from '../errors/messages.js';

// Minor-unit digits per currency: XAF has none, CAD and EUR have two.
export const CURRENCY_DIGITS = { XAF: 0, CAD: 2, EUR: 2 } as const;
export type Currency = keyof typeof CURRENCY_DIGITS;

export const currencySchema = z.enum(['XAF', 'CAD', 'EUR']);

export const moneySchema = z.object({
  amount: z.number().int(),
  currency: currencySchema,
});
export type Money = z.infer<typeof moneySchema>;

export function money(amount: number, currency: Currency): Money {
  if (!Number.isInteger(amount)) throw new RangeError('Money amount must be an integer');
  return { amount, currency };
}

export function addMoney(a: Money, b: Money): Money {
  if (a.currency !== b.currency) throw new RangeError('Cannot add different currencies');
  return money(a.amount + b.amount, a.currency);
}

const LOCALES: Record<Language, string> = { fr: 'fr-CA', en: 'en-CA' };

export function formatMoney(value: Money, language: Language): string {
  const digits = CURRENCY_DIGITS[value.currency];
  return new Intl.NumberFormat(LOCALES[language], {
    style: 'currency',
    currency: value.currency,
    currencyDisplay: value.currency === 'CAD' ? 'narrowSymbol' : 'symbol',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value.amount / 10 ** digits);
}
