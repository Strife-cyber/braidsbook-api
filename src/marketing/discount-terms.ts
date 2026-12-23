import { z } from 'zod';
import { type Money, moneySchema } from '../common/money/money.js';
import { discountType } from '../db/schema/index.js';
import type { DiscountTerms } from './discount.js';

// A percentage has `percentOff`, a fixed discount has `amountOff`. Amounts only work for bookings
// in their currency; without any, the discount works everywhere.
export const discountSchema = z.object({
  discountType: z.enum(discountType.enumValues).meta({ id: 'DiscountType' }),
  percentOff: z.number().int().nullable(),
  amountOff: moneySchema.nullable(),
  minAmount: moneySchema.nullable(),
  maxDiscount: moneySchema.nullable(),
});

const positive = moneySchema.refine(({ amount }) => amount > 0, { message: 'above zero' });
const optional = positive.nullable().default(null);
export const discountInputFields = {
  percentOff: z.number().int().min(1).max(100).nullable().default(null),
  amountOff: optional,
  minAmount: optional,
  // Null: no cap.
  maxDiscount: optional,
};
type DiscountInput = {
  percentOff: number | null;
  amountOff: Money | null;
  minAmount: Money | null;
  maxDiscount: Money | null;
};

export function checkDiscount(input: DiscountInput, ctx: z.RefinementCtx): void {
  const refuse = (field: keyof DiscountInput, message: string) =>
    ctx.addIssue({ code: 'custom', path: [field], message });
  if ((input.percentOff === null) === (input.amountOff === null)) {
    refuse('percentOff', 'either a percentage or an amount');
  }
  if (input.amountOff && input.maxDiscount) refuse('maxDiscount', 'only for a percentage');
  if (currenciesOf(input).size > 1) refuse('minAmount', 'one currency for all amounts');
}

const currenciesOf = ({ amountOff, minAmount, maxDiscount }: DiscountInput) =>
  new Set([amountOff, minAmount, maxDiscount].flatMap((money) => money?.currency ?? []));

export function discountColumns(input: DiscountInput) {
  const [currencyCode = null] = currenciesOf(input);
  return {
    discountType: input.amountOff ? ('fixed' as const) : ('percentage' as const),
    discountValue: input.amountOff?.amount ?? input.percentOff ?? 0,
    minAmount: input.minAmount?.amount ?? 0,
    maxDiscount: input.maxDiscount?.amount ?? null,
    currencyCode,
  };
}

type Terms = DiscountTerms & { minAmount: number; currencyCode: string | null };

export function presentDiscount(terms: Terms): z.infer<typeof discountSchema> {
  const isPercentage = terms.discountType === 'percentage';
  const currency = terms.currencyCode && moneySchema.shape.currency.parse(terms.currencyCode);
  const money = (amount: number | null) =>
    currency && amount !== null ? { amount, currency } : null;
  return {
    discountType: terms.discountType,
    percentOff: isPercentage ? terms.discountValue : null,
    amountOff: isPercentage ? null : money(terms.discountValue),
    minAmount: money(terms.minAmount || null),
    maxDiscount: money(terms.maxDiscount),
  };
}
