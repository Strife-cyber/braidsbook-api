import type { discountType } from '../db/schema/index.js';

export type DiscountTerms = {
  discountType: (typeof discountType.enumValues)[number];
  discountValue: number;
  maxDiscount: number | null;
};

// Minor units taken off a total: never more than the cap, never more than the total.
export function discountAmount(terms: DiscountTerms, total: number): number {
  const wanted =
    terms.discountType === 'percentage'
      ? Math.round((total * terms.discountValue) / 100)
      : terms.discountValue;
  return Math.max(0, Math.min(wanted, terms.maxDiscount ?? wanted, total));
}
