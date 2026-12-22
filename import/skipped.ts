import type { Ctx } from './lib.js';

const PARKED = 'parked until Stripe is validated';
const NO_PLACE = 'the new schema has no place for it';
const PAYMENTS = 'no payments or commissions in the new product';

/** Why each old table that no module reads is left behind. A table missing here is flagged. */
const WHY: Record<string, string> = {
  Subscription: PARKED,
  SubscriptionHistory: PARKED,
  Paiement: PAYMENTS,
  CommissionRule: PAYMENTS,
  EarningsTransaction: PAYMENTS,
  Payout: PAYMENTS,
  PayoutItem: PAYMENTS,
  PlatformCommissionConfig: 'commission waits for Stripe',
  PlatformLedgerEntry: 'commission waits for Stripe',
  PlatformSettlement: 'commission waits for Stripe',
  Identity: 'identity documents wait for the compliance module',
  IdentityDocument: 'identity documents wait for the compliance module',
  IdentityDocumentFile: 'identity documents wait for the compliance module',
  DemandeSuppression: 'erasure requests wait for the compliance module',
  Token: 'login and one-time tokens: everyone signs in again',
  ResetPasswordToken: 'one-time tokens',
  TokenCommentaireNoteCoiffure: 'one-time review links',
  MailJob: 'log of mails',
  MailTask: 'mail queue',
  Notifications: 'log of profile and reset mails',
  Notification_mobile: 'push queue',
  PushSubscription: 'browser subscriptions without a user',
  SalonAlert: 'salon alerts were dropped',
  SalonClientNote: 'client notes were dropped',
  Contact: 'copy of mails already sent',
  Articles: 'no article in the new format: check by hand if it has rows',
  Comments: 'comments on articles were dropped',
  Posts: 'unused blog posts: check by hand if one matters',
  Sections: 'parts of those posts',
  HairdresserPenalty: 'computed from bookings; suspensions are in the status history',
  ServiceSubmission: 'old service requests: the team proposes again',
  ReferralEvent: 'log of referrals',
  ReferralProgram: 'no setting for the welcome coupon',
  CouponHistory: 'log of coupons',
  CampaignConfig: 'Facebook campaign was dropped',
  CampaignPublication: 'Facebook campaign was dropped',
  Discount: 'replaced by coupons',
  DiscountHistory: 'replaced by coupons',
  Localisation: 'read with hairdressers',
  TypeCoiffure: 'now the hairstyle type',
  TypeImage: 'lookup list',
  TypeUtilisateur: 'lookup list',
  ActivityArea: 'lookup list',
  Ville: 'lookup list',
  ProductCategory: 'the new list comes from a migration',
  VisitHistory: 'visit counter',
  UserTourSeen: NO_PLACE,
  File: 'read with the pictures',
  Image: 'read with galleries and hairstyles; pictures of owners not imported stay behind',
};

/** Lists every old table no module read, so that nothing is left behind without being seen. */
export async function reportSkipped(ctx: Ctx) {
  const read = new Set([...ctx.report.sources.keys()].map((k) => k.split(/[ .(+]/)[0]));
  const [tables] = await ctx.my.query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'");
  for (const row of tables as Record<string, string>[]) {
    const table = Object.values(row)[0] as string;
    if (read.has(table)) continue;
    const [counted] = await ctx.my.query(`SELECT COUNT(*) AS n FROM \`${table}\``);
    const n = Number((counted as { n: number }[])[0]?.n ?? 0);
    if (!n) continue;
    const why = table.startsWith('_bak_') ? 'backup copy' : WHY[table];
    ctx.report.read(table, n);
    ctx.report.drop(table, why ?? 'NOT HANDLED: no module reads it', n);
  }
}
