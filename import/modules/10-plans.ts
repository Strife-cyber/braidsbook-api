import { add, asDate, type Ctx, readAll, uuid7At } from '../lib.js';

/**
 * Plans only. Subscriptions and Stripe ids wait for Stripe to be validated, and the old database
 * does not hold the limits of a plan (they are in the old code).
 */
export async function importPlans(ctx: Ctx) {
  const rows = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM SubscriptionPlan',
    'SubscriptionPlan',
  );
  for (const p of rows) {
    add(ctx, 'plans', {
      id: uuid7At(asDate(p.created_at)),
      code: p.name,
      price: p.price_cents,
      currency: p.currency,
      stripe_price_id: null,
      active: !!p.is_active,
    });
    ctx.report.keep('SubscriptionPlan');
  }
  ctx.report.guess(
    'plans imported without limits or Stripe price ids: enter them in the admin panel',
  );
}
