ALTER TABLE "coupons" ADD COLUMN "currency_code" char(3);--> statement-breakpoint
ALTER TABLE "loyalty_rewards" ADD COLUMN "currency_code" char(3);--> statement-breakpoint
ALTER TABLE "promo_codes" ADD COLUMN "currency_code" char(3);--> statement-breakpoint
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_currency" CHECK ((currency_code IS NOT NULL) OR (discount_type = 'percentage' AND min_amount = 0 AND max_discount IS NULL));--> statement-breakpoint
ALTER TABLE "loyalty_rewards" ADD CONSTRAINT "loyalty_rewards_currency" CHECK ((currency_code IS NOT NULL) OR (discount_type = 'percentage' AND min_amount = 0 AND max_discount IS NULL));--> statement-breakpoint
ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_currency" CHECK ((currency_code IS NOT NULL) OR (discount_type = 'percentage' AND min_amount = 0 AND max_discount IS NULL));--> statement-breakpoint
COMMENT ON COLUMN public.coupons.currency_code IS 'ISO 4217, for the amounts of the discount; empty when it is a plain percentage, which works in every currency';--> statement-breakpoint
COMMENT ON COLUMN public.loyalty_rewards.currency_code IS 'ISO 4217, for the amounts of the discount; empty when it is a plain percentage, which works in every currency';--> statement-breakpoint
COMMENT ON COLUMN public.promo_codes.currency_code IS 'ISO 4217, for the amounts of the discount; empty when it is a plain percentage, which works in every currency';
