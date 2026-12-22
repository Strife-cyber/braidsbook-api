import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { discountAmount } from '../src/marketing/discount.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
let week = 0;

const client = async () => ({ userId: await t.fixtures.user('client'), role: 'client' }) as const;
type Client = Awaited<ReturnType<typeof client>>;

// Each booking has its own hairdresser and costs 45 euros.
const bookWith = async (as: Client, codes: { couponCode?: string; promoCode?: string }) => {
  const pro = await t.fixtures.hairdresser();
  await t.fixtures.service(pro.id, braids);
  const startsAt = new Date(Date.parse('2030-01-07T08:00:00Z') + 7 * 86_400_000 * week++);
  const body = { hairstyleId: braids, hairdresserId: pro.id, mode: 'pro_place', ...codes };
  const res = await t.call('POST', 'reservations', as, {
    ...body,
    startsAt: startsAt.toISOString(),
  });
  return res.json();
};
const coupon = async (
  clientId: string,
  input: { currency?: string | null; min?: number; until?: string; value?: number } = {},
) => {
  const code = `C-${uuidv7()}`;
  await t.sql`INSERT INTO coupons (id, code, client_id, discount_type, discount_value, min_amount, currency_code, valid_from, valid_until)
    VALUES (${uuidv7()}, ${code}, ${clientId}, 'percentage', ${input.value ?? 10}, ${input.min ?? 0}, ${input.currency === undefined ? 'EUR' : input.currency},
      '2020-01-01', ${input.until ?? '2040-01-01'})`;
  return code;
};
const promo = async (
  input: { currency?: string | null; maxUses?: number; salonId?: string; active?: boolean } = {},
) => {
  const code = `P-${uuidv7()}`;
  await t.sql`INSERT INTO promo_codes (id, code, name, discount_type, discount_value, currency_code, max_uses, salon_id, active, valid_from)
    VALUES (${uuidv7()}, ${code}, 'Promo', 'fixed', 1000, ${input.currency === undefined ? 'EUR' : input.currency}, ${input.maxUses ?? null},
      ${input.salonId ?? null}, ${input.active ?? true}, '2020-01-01')`;
  return code;
};

beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Discounted braids');
});
afterAll(() => t.stop());

test('a discount respects its cap and never exceeds the total', () => {
  const percent = { discountType: 'percentage', discountValue: 15, maxDiscount: null } as const;
  expect(discountAmount(percent, 4550)).toBe(683);
  expect(discountAmount({ ...percent, maxDiscount: 500 }, 4550)).toBe(500);
  const fixed = { discountType: 'fixed', discountValue: 5000, maxDiscount: null } as const;
  expect(discountAmount(fixed, 4550)).toBe(4550);
  expect(discountAmount(fixed, 9000)).toBe(5000);
});

test('a coupon works once, for its owner only', async () => {
  const [me, other] = [await client(), await client()];
  const couponCode = await coupon(me.userId);
  expect((await bookWith(other, { couponCode })).code).toBe('discount.invalid');
  expect(await bookWith(me, { couponCode })).toMatchObject({
    price: { amount: 4500 },
    discount: { amount: 450 },
    total: { amount: 4050 },
  });
  expect((await bookWith(me, { couponCode })).code).toBe('discount.invalid');
});

test('a coupon used twice at the same moment is taken once', async () => {
  const me = await client();
  const couponCode = await coupon(me.userId);
  const answers = await Promise.all([bookWith(me, { couponCode }), bookWith(me, { couponCode })]);
  expect(answers.filter((body) => body.code === 'discount.invalid')).toHaveLength(1);
});

test('expired coupons and too small amounts are refused, and nothing is booked', async () => {
  const me = await client();
  const expired = await coupon(me.userId, { until: '2021-01-01' });
  expect((await bookWith(me, { couponCode: expired })).code).toBe('discount.invalid');
  const large = await coupon(me.userId, { min: 4501 });
  expect((await bookWith(me, { couponCode: large })).code).toBe('discount.minimum_not_reached');
  expect(await t.sql`SELECT 1 FROM reservations WHERE client_id = ${me.userId}`).toHaveLength(0);
});

test('a promo code works once per client, up to its number of uses', async () => {
  const promoCode = await promo({ maxUses: 2 });
  const [a, b, c] = [await client(), await client(), await client()];
  expect((await bookWith(a, { promoCode })).discount.amount).toBe(1000);
  expect((await bookWith(a, { promoCode })).code).toBe('discount.invalid');
  expect((await bookWith(b, { promoCode })).discount.amount).toBe(1000);
  expect((await bookWith(c, { promoCode })).code).toBe('discount.invalid');
});

test('inactive, unknown and other salons’ promo codes are refused', async () => {
  const me = await client();
  const salon = await t.fixtures.salon();
  for (const promoCode of [
    await promo({ active: false }),
    await promo({ salonId: salon.id }),
    'NOPE',
  ]) {
    expect((await bookWith(me, { promoCode })).code).toBe('discount.invalid');
  }
});

test('a code with amounts only works in its currency; a plain percentage works everywhere', async () => {
  const me = await client();
  const couponCode = await coupon(me.userId, { currency: 'CAD' });
  expect((await bookWith(me, { couponCode })).code).toBe('discount.wrong_currency');
  const promoCode = await promo({ currency: 'XAF' });
  expect((await bookWith(me, { promoCode })).code).toBe('discount.wrong_currency');
  const anywhere = await coupon(me.userId, { currency: null });
  expect(await bookWith(me, { couponCode: anywhere })).toMatchObject({ discount: { amount: 450 } });
  // The database itself refuses an amount without a currency.
  await expect(promo({ currency: null })).rejects.toThrow('promo_codes_currency');
  await expect(coupon(me.userId, { currency: null, min: 1000 })).rejects.toThrow(
    'coupons_currency',
  );
});
