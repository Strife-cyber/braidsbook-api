CREATE INDEX "login_sessions_user_id_idx" ON "login_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "login_sessions_expires_at_idx" ON "login_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "places_location_idx" ON "places" USING gist ("location");--> statement-breakpoint
CREATE INDEX "salon_members_salon_id_idx" ON "salon_members" USING btree ("salon_id");--> statement-breakpoint
CREATE INDEX "time_off_hairdresser_id_idx" ON "time_off" USING btree ("hairdresser_id");--> statement-breakpoint
CREATE INDEX "reservations_client_id_idx" ON "reservations" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "reservations_salon_id_idx" ON "reservations" USING btree ("salon_id");--> statement-breakpoint
CREATE INDEX "reservations_hairdresser_id_starts_at_idx" ON "reservations" USING btree ("hairdresser_id","starts_at");--> statement-breakpoint
CREATE INDEX "coupons_client_id_idx" ON "coupons" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "loyalty_point_entries_client_id_idx" ON "loyalty_point_entries" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "promo_code_redemptions_promo_code_id_idx" ON "promo_code_redemptions" USING btree ("promo_code_id");--> statement-breakpoint
CREATE INDEX "conversation_participants_user_id_idx" ON "conversation_participants" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "orders_buyer_id_idx" ON "orders" USING btree ("buyer_id");--> statement-breakpoint
CREATE INDEX "orders_seller_id_idx" ON "orders" USING btree ("seller_id");--> statement-breakpoint
CREATE INDEX "products_seller_id_idx" ON "products" USING btree ("seller_id");