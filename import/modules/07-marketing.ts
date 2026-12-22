import { add, asDate, type Ctx, readAll, text, uuid7At } from '../lib.js';
import { toMinor, toMinorIn } from '../shared.js';
import { salonInfo } from './02-professionals.js';

const REASON: Record<string, string> = {
  reservation: 'booking',
  notice: 'review',
  sponsorship: 'referral_signup',
  registration: 'registration',
};

/** The discount columns shared by codes, coupons and rewards. A maximum of 0 means none. */
function discount(r: Record<string, any>, currency: string) {
  const max = Number(r.max_discount_amount ?? 0);
  return {
    discount_type: r.discount_type,
    discount_value:
      r.discount_type === 'fixed'
        ? toMinorIn(r.discount_value, currency)
        : Math.round(Number(r.discount_value)),
    min_amount: toMinorIn(r.min_order_amount, currency),
    max_discount: max > 0 ? toMinorIn(max, currency) : null,
    currency_code: currency,
  };
}

async function importReferrals(ctx: Ctx) {
  const rows = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM Referral ORDER BY created_at, id',
    'Referral',
  );
  const sponsors = new Set<string>();
  const referred = new Set<string>();
  for (const r of rows) {
    const sponsorId = ctx.ids.find('client', r.sponsor_client_id);
    if (!sponsorId) {
      ctx.report.drop('Referral', 'sponsor not found');
      continue;
    }
    const childId = ctx.ids.find('client', r.referred_client_id);
    if (childId && childId !== sponsorId && !referred.has(childId)) {
      referred.add(childId);
      add(ctx, 'referrals', {
        referred_id: childId,
        sponsor_id: sponsorId,
        referred_at: asDate(r.created_at) ?? new Date(),
      });
    }
    if (sponsors.has(sponsorId))
      ctx.report.drop('Referral', 'second code of the same sponsor: one code per client');
    else {
      sponsors.add(sponsorId);
      add(ctx, 'referral_codes', { client_id: sponsorId, code: text(r.code) });
      ctx.report.keep('Referral');
    }
  }
}

async function importPoints(ctx: Ctx) {
  const rows = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM BonusHistory',
    'BonusHistory',
  );
  const balance = new Map<string, number>();
  for (const h of rows) {
    const clientId = ctx.ids.find('client', h.client_id);
    if (!clientId) {
      ctx.report.drop('BonusHistory', 'client not found');
      continue;
    }
    const points = Math.abs(Number(h.amount_points)) * (h.type === 'use' ? -1 : 1);
    balance.set(clientId, (balance.get(clientId) ?? 0) + points);
    add(ctx, 'loyalty_point_entries', {
      id: uuid7At(asDate(h.created_date)),
      client_id: clientId,
      points,
      reason: h.type === 'use' ? 'coupon' : REASON[h.bonus_action],
      reservation_id: null,
      created_at: asDate(h.created_date) ?? new Date(),
    });
    ctx.report.keep('BonusHistory');
  }
  const [clients] = await ctx.my.query('SELECT id, fidelity_points FROM Client');
  for (const c of clients as { id: number; fidelity_points: number | null }[]) {
    const userId = ctx.ids.find('client', c.id);
    if (userId && Number(c.fidelity_points ?? 0) !== (balance.get(userId) ?? 0))
      ctx.report.guess('stored point balance differs from the history: the history wins');
  }
}

async function importRewards(ctx: Ctx) {
  const rows = await readAll<Record<string, any>>(ctx, 'SELECT * FROM CouponRule', 'CouponRule');
  for (const r of rows) {
    if (!(r.points_threshold > 0) || !(Number(r.discount_value) > 0)) {
      ctx.report.drop('CouponRule', 'costs no points: not a reward one can buy');
      continue;
    }
    ctx.report.guess('reward amounts have no currency in the old data: read as CAD');
    add(ctx, 'loyalty_rewards', {
      id: uuid7At(asDate(r.created_at)),
      name: text(r.name),
      points_cost: r.points_threshold,
      ...discount(r, 'CAD'),
      valid_days: r.validity_days,
      active: !!r.is_active,
    });
    ctx.report.keep('CouponRule');
  }
}

async function importCoupons(ctx: Ctx) {
  const rows = await readAll<Record<string, any>>(ctx, 'SELECT * FROM Coupon', 'Coupon');
  for (const c of rows) {
    const clientId = ctx.ids.find('client', c.client_id);
    const from = asDate(c.valid_from);
    const until = asDate(c.valid_until);
    if (!clientId || !from || !until || until <= from) {
      ctx.report.drop('Coupon', 'client not found or empty validity period');
      continue;
    }
    const id = uuid7At(asDate(c.created_at));
    add(ctx, 'coupons', {
      id,
      code: text(c.code),
      client_id: clientId,
      ...discount(c, c.currency),
      valid_from: from,
      valid_until: until,
    });
    const reservationId = ctx.ids.find('reservation', c.reservation_id);
    if (c.is_used && reservationId) {
      add(ctx, 'coupon_redemptions', {
        coupon_id: id,
        reservation_id: reservationId,
        amount: c.discount_type === 'fixed' ? toMinorIn(c.discount_value, c.currency) : 0,
      });
    }
    if (c.is_used) ctx.report.guess('used coupon: amount saved is not recorded for percentages');
    ctx.report.keep('Coupon');
  }
}

async function importPromoCodes(ctx: Ctx) {
  const rows = await readAll<Record<string, any>>(ctx, 'SELECT * FROM PromoCode', 'PromoCode');
  const countries = new Map<string, string>();
  for (const p of rows) {
    const salon = p.salon_id == null ? null : salonInfo.get(p.salon_id);
    if (salon === undefined) {
      ctx.report.drop('PromoCode', 'its salon was not imported');
      continue;
    }
    const country = salon?.country ?? 'CA';
    if (!salon) ctx.report.guess('promo code for everyone: amounts read as CAD');
    const id = ctx.ids.make('promo', p.id, asDate(p.created_at));
    countries.set(id, country);
    add(ctx, 'promo_codes', {
      id,
      code: text(p.code).toUpperCase(),
      name: text(p.name),
      ...discount(p, country === 'CM' ? 'XAF' : country === 'FR' ? 'EUR' : 'CAD'),
      salon_id: salon?.id ?? null,
      max_uses: p.max_uses,
      valid_from: asDate(p.valid_from) ?? new Date(),
      valid_until: asDate(p.valid_until),
      active: !!p.is_active,
    });
    ctx.report.keep('PromoCode');
  }
  const uses = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM PromoCodeUsage',
    'PromoCodeUsage',
  );
  for (const u of uses) {
    const promoId = ctx.ids.find('promo', u.promo_code_id);
    const reservationId = ctx.ids.find('reservation', u.reservation_id);
    if (!promoId || !reservationId) {
      ctx.report.drop('PromoCodeUsage', 'its code or booking was not imported');
      continue;
    }
    add(ctx, 'promo_code_redemptions', {
      reservation_id: reservationId,
      promo_code_id: promoId,
      amount: toMinor(u.discount_amount, countries.get(promoId) ?? 'CA'),
    });
    ctx.report.keep('PromoCodeUsage');
  }
}

export async function importMarketing(ctx: Ctx) {
  await importReferrals(ctx);
  await importPoints(ctx);
  await importRewards(ctx);
  await importCoupons(ctx);
  await importPromoCodes(ctx);
}
