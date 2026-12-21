-- The sentence each table and column states (the design record in schema/*.dbml), kept in the database.
COMMENT ON EXTENSION btree_gist IS 'support for indexing common datatypes in GiST';--> statement-breakpoint
COMMENT ON EXTENSION citext IS 'data type for case-insensitive character strings';--> statement-breakpoint
COMMENT ON EXTENSION postgis IS 'PostGIS geometry and geography spatial types and functions';--> statement-breakpoint
COMMENT ON TABLE public.announcement_images IS 'The announcement announcement_id shows the file file_id as picture number position.';--> statement-breakpoint
COMMENT ON TABLE public.announcements IS 'The announcement title with body and closing_text was created by an admin at created_at and is shown in the app while active.';--> statement-breakpoint
COMMENT ON COLUMN public.announcements.closing_text IS 'line shown at the end of the announcement';--> statement-breakpoint
COMMENT ON TABLE public.audit_log IS 'The actor actor_id did action to the entity entity_type entity_id at created_at, with details of what changed. Rows are only added, never changed. Anything worth tracing writes a row; no new table is needed.';--> statement-breakpoint
COMMENT ON COLUMN public.audit_log.id IS 'UUIDv7, so rows sort by time';--> statement-breakpoint
COMMENT ON COLUMN public.audit_log.actor_id IS 'who did it; empty when the system did, e.g. an automatic suspension';--> statement-breakpoint
COMMENT ON COLUMN public.audit_log.action IS 'e.g. user.status_changed, salon.member_role_changed, setting.updated, product.blocked';--> statement-breakpoint
COMMENT ON COLUMN public.audit_log.entity_type IS 'what it was done to: user, salon, product, setting, ...';--> statement-breakpoint
COMMENT ON COLUMN public.audit_log.entity_id IS 'its id, or its key for a setting';--> statement-breakpoint
COMMENT ON COLUMN public.audit_log.details IS 'what changed, e.g. {from: active, to: suspended, until: ..., reason: ...}';--> statement-breakpoint
COMMENT ON TABLE public.billing_customers IS 'The user user_id is the Stripe customer stripe_customer_id.';--> statement-breakpoint
COMMENT ON TABLE public.calendar_days_off IS 'The calendar calendar_id is closed on on_date, whatever its weekly hours say, for the reason label. A day off wins over special hours on the same date.';--> statement-breakpoint
COMMENT ON COLUMN public.calendar_days_off.label IS 'e.g. Christmas Day, or empty';--> statement-breakpoint
COMMENT ON TABLE public.calendar_special_hours IS 'On on_date the calendar calendar_id is open from start_time to end_time instead of its weekly hours. Also how a one-off available day, or a date range, is stored: one row per date.';--> statement-breakpoint
COMMENT ON TABLE public.calendar_weekly_hours IS 'The calendar calendar_id is open every weekday from start_time to end_time. Monday to Friday is five rows; a lunch break makes two rows in a day. Replaces DisponibiliteWeeklyConfig, Disponibilite and SalonOpeningHours.';--> statement-breakpoint
COMMENT ON COLUMN public.calendar_weekly_hours.start_time IS 'hour of the day, e.g. 09:00';--> statement-breakpoint
COMMENT ON COLUMN public.calendar_weekly_hours.end_time IS 'hour of the day, e.g. 17:00';--> statement-breakpoint
COMMENT ON TABLE public.calendars IS 'The calendar id exists. It belongs to exactly one hairdresser or one salon (their calendar_id), which gives both the same hours tables with a real foreign key.';--> statement-breakpoint
COMMENT ON TABLE public.calls IS 'The user caller_id started an audio or video call in the conversation conversation_id at started_at; it was answered at answered_at and ended at ended_at. The media itself goes through the call server and is never stored.';--> statement-breakpoint
COMMENT ON COLUMN public.calls.answered_at IS 'empty when nobody picked up: a missed call';--> statement-breakpoint
COMMENT ON COLUMN public.calls.ended_at IS 'empty while the call is going on, or when it ended without being answered';--> statement-breakpoint
COMMENT ON TABLE public.client_homes IS 'The client user_id lives at place_id: the address a hairdresser travels to for at-home appointments. Only clients who gave an address have a row.';--> statement-breakpoint
COMMENT ON COLUMN public.client_homes.user_id IS 'a user whose role is client';--> statement-breakpoint
COMMENT ON TABLE public.conversation_participants IS 'The user user_id takes part in the conversation conversation_id and last read it at last_read_at. Unread messages are the ones after that time.';--> statement-breakpoint
COMMENT ON COLUMN public.conversation_participants.last_read_at IS 'empty until the user has opened the chat';--> statement-breakpoint
COMMENT ON COLUMN public.conversation_participants.hidden IS 'the user removed the chat from their list';--> statement-breakpoint
COMMENT ON TABLE public.conversations IS 'The conversation id is the chat about the reservation reservation_id, opened at created_at. One chat per reservation.';--> statement-breakpoint
COMMENT ON TABLE public.countries IS 'The country code has the phone prefix dial_code and uses the currency currency_code. Names are translated from the code, not stored. A row exists only for countries the app is open in.';--> statement-breakpoint
COMMENT ON COLUMN public.countries.code IS 'ISO 3166-1, e.g. CM, CA, FR';--> statement-breakpoint
COMMENT ON COLUMN public.countries.dial_code IS '+237, +1, +33; not unique, Canada and the US share +1';--> statement-breakpoint
COMMENT ON COLUMN public.countries.currency_code IS 'ISO 4217: XAF, CAD, EUR';--> statement-breakpoint
COMMENT ON TABLE public.coupon_redemptions IS 'The coupon coupon_id was used on the reservation reservation_id and took amount off. A used coupon has a row; it cannot be used twice.';--> statement-breakpoint
COMMENT ON COLUMN public.coupon_redemptions.amount IS 'minor units taken off at the time';--> statement-breakpoint
COMMENT ON TABLE public.coupons IS 'The coupon code belongs to the client client_id and gives discount_value off, of the kind discount_type, from valid_from until valid_until. Terms are copied from the reward when earned, so later changes to a reward do not alter it.';--> statement-breakpoint
COMMENT ON COLUMN public.coupons.max_discount IS 'empty means no cap';--> statement-breakpoint
COMMENT ON TABLE public.devices IS 'The user user_id uses the device device_id of platform and receives pushes at push_token, last updated at updated_at. Signing out removes the row.';--> statement-breakpoint
COMMENT ON COLUMN public.devices.device_id IS 'identifier the app generates for the phone or browser';--> statement-breakpoint
COMMENT ON COLUMN public.devices.push_token IS 'where to send the push; changes when the system renews it';--> statement-breakpoint
COMMENT ON TABLE public.files IS 'The file id is stored at storage_key, has type mime_type and was uploaded at uploaded_at.';--> statement-breakpoint
COMMENT ON COLUMN public.files.storage_key IS 'object key only, never a URL';--> statement-breakpoint
COMMENT ON COLUMN public.files.mime_type IS 'image, pdf or video is read from this';--> statement-breakpoint
COMMENT ON TABLE public.hairdresser_photos IS 'The photo file_id is in the gallery of hairdresser_id. Shown in order of upload.';--> statement-breakpoint
COMMENT ON TABLE public.hairdresser_services IS 'The independent hairdresser hairdresser_id does the hairstyle hairstyle_id for price, taking duration_minutes.';--> statement-breakpoint
COMMENT ON COLUMN public.hairdresser_services.hairdresser_id IS 'an independent hairdresser, not a salon member';--> statement-breakpoint
COMMENT ON COLUMN public.hairdresser_services.price IS 'minor units, in the currency of the hairdresser country';--> statement-breakpoint
COMMENT ON TABLE public.hairdressers IS 'The user user_id works as a hairdresser: serves clients according to service_mode, charges travel_fee to travel, describes themself with bio and is based at place_id and keeps their hours in calendar_id.';--> statement-breakpoint
COMMENT ON COLUMN public.hairdressers.user_id IS 'a user whose role is hairdresser';--> statement-breakpoint
COMMENT ON COLUMN public.hairdressers.service_mode IS 'was moblt: at the client home, at the hairdresser place, or both';--> statement-breakpoint
COMMENT ON COLUMN public.hairdressers.travel_fee IS 'minor units; 0 when the hairdresser does not travel';--> statement-breakpoint
COMMENT ON COLUMN public.hairdressers.bio IS 'was descrt';--> statement-breakpoint
COMMENT ON COLUMN public.hairdressers.place_id IS 'where clients come; the app computes distance from it';--> statement-breakpoint
COMMENT ON COLUMN public.hairdressers.calendar_id IS 'their hours, module 5';--> statement-breakpoint
COMMENT ON TABLE public.hairstyle_images IS 'The photo file_id illustrates the hairstyle hairstyle_id. A hairdresser own work photos go to their gallery (module 3).';--> statement-breakpoint
COMMENT ON TABLE public.hairstyles IS 'The hairstyle id is called name, is described by description, is of type, was created by created_by, and is part of the official catalogue or not.';--> statement-breakpoint
COMMENT ON COLUMN public.hairstyles.created_by IS 'a staff user for official hairstyles, the hairdresser or salon owner for custom ones';--> statement-breakpoint
COMMENT ON COLUMN public.hairstyles.is_official IS 'official = in the catalogue shown to everyone; custom = reached through the services of whoever made it';--> statement-breakpoint
COMMENT ON COLUMN public.hairstyles.name IS 'unique among official hairstyles only';--> statement-breakpoint
COMMENT ON COLUMN public.hairstyles.type IS 'was TypeCoiffure: Tresses, Sans Tresses, autre';--> statement-breakpoint
COMMENT ON TABLE public.login_sessions IS 'The user user_id is signed in on one phone, whose current refresh token has hash token_hash, until expires_at. Logging out deletes the row.';--> statement-breakpoint
COMMENT ON COLUMN public.login_sessions.token_hash IS 'sha256 of the current refresh token, never the token itself';--> statement-breakpoint
COMMENT ON TABLE public.loyalty_point_entries IS 'The client client_id gained or spent points (negative when spent) for reason at created_at. The balance is the sum of the points. Replaces BonusHistory.';--> statement-breakpoint
COMMENT ON COLUMN public.loyalty_point_entries.points IS 'positive when earned, negative when spent';--> statement-breakpoint
COMMENT ON COLUMN public.loyalty_point_entries.reservation_id IS 'only for booking and review points, so they are never given twice';--> statement-breakpoint
COMMENT ON TABLE public.loyalty_rewards IS 'The reward id called name costs points_cost points and gives a coupon of discount_value, of the kind discount_type, for valid_days days. A client with enough points gets the coupon automatically.';--> statement-breakpoint
COMMENT ON COLUMN public.loyalty_rewards.discount_value IS 'percent for percentage, minor units for fixed';--> statement-breakpoint
COMMENT ON COLUMN public.loyalty_rewards.min_amount IS 'smallest booking price the coupon applies to';--> statement-breakpoint
COMMENT ON COLUMN public.loyalty_rewards.max_discount IS 'empty means no cap';--> statement-breakpoint
COMMENT ON COLUMN public.loyalty_rewards.valid_days IS 'how long a coupon lasts once earned';--> statement-breakpoint
COMMENT ON TABLE public.message_attachments IS 'The message message_id carries the file file_id as its attachment number position. A text-only message has none.';--> statement-breakpoint
COMMENT ON COLUMN public.message_attachments."position" IS 'order of the attachment inside the message, from 1';--> statement-breakpoint
COMMENT ON COLUMN public.message_attachments.file_id IS 'the file mime_type tells an image from audio';--> statement-breakpoint
COMMENT ON TABLE public.messages IS 'The user sender_id wrote body in the conversation conversation_id at sent_at. The last message of a chat is the latest row, not a copy stored on the conversation.';--> statement-breakpoint
COMMENT ON COLUMN public.messages.body IS 'empty when the message is only an attachment';--> statement-breakpoint
COMMENT ON TABLE public.notifications IS 'The user user_id was told about the booking reservation_id, of kind kind, at created_at, and read it at read_at. The same list shows the push and the in-app item.';--> statement-breakpoint
COMMENT ON COLUMN public.notifications.reservation_id IS 'every notification is about a booking';--> statement-breakpoint
COMMENT ON COLUMN public.notifications.read_at IS 'empty until the user opens it';--> statement-breakpoint
COMMENT ON TABLE public.order_items IS 'The order order_id includes quantity of the product product_id at unit_price each.';--> statement-breakpoint
COMMENT ON COLUMN public.order_items.unit_price IS 'price agreed when ordered, minor units';--> statement-breakpoint
COMMENT ON TABLE public.orders IS 'The client buyer_id ordered from the seller seller_id for pickup or delivery to delivery_place_id, with the remark note; it is pending, confirmed, ready, delivered or cancelled. One seller per order.';--> statement-breakpoint
COMMENT ON COLUMN public.orders.buyer_id IS 'a client';--> statement-breakpoint
COMMENT ON COLUMN public.orders.delivery_place_id IS 'empty for pickup';--> statement-breakpoint
COMMENT ON TABLE public.places IS 'The place google_place_id is called label, lies at location, is in country_code and keeps time in timezone. Salons, hairdressers, clients and work zones all point to a place instead of repeating an address.';--> statement-breakpoint
COMMENT ON COLUMN public.places.label IS 'e.g. Akwa, Douala, Cameroon';--> statement-breakpoint
COMMENT ON COLUMN public.places.location IS 'PostGIS point: one column for lat and lng, and distance queries';--> statement-breakpoint
COMMENT ON COLUMN public.places.timezone IS 'IANA, e.g. America/Toronto; worked out from the point when the place is created';--> statement-breakpoint
COMMENT ON TABLE public.plan_limits IS 'The plan plan_id allows at most max_amount of resource. A resource with no row is unlimited. For monthly_reservations the count restarts each calendar month.';--> statement-breakpoint
COMMENT ON TABLE public.plans IS 'The plan code costs price per month in currency, billed through the Stripe price stripe_price_id.';--> statement-breakpoint
COMMENT ON COLUMN public.plans.code IS 'free, individual_pro, team';--> statement-breakpoint
COMMENT ON COLUMN public.plans.price IS 'per month, minor units; 0 for the free plan';--> statement-breakpoint
COMMENT ON COLUMN public.plans.stripe_price_id IS 'empty for the free plan, which is not billed';--> statement-breakpoint
COMMENT ON TABLE public.product_categories IS 'The category id is called name (shampoo, conditioner, ...). Managed by the admin.';--> statement-breakpoint
COMMENT ON TABLE public.product_favorites IS 'The user user_id saved the product product_id as a favorite.';--> statement-breakpoint
COMMENT ON TABLE public.product_images IS 'The product product_id shows the file file_id as its picture number position.';--> statement-breakpoint
COMMENT ON COLUMN public.product_images."position" IS 'from 1; the first one is the main image';--> statement-breakpoint
COMMENT ON TABLE public.product_reviews IS 'The buyer of the order order_id rated the product product_id received there, with rating out of 5 and comment. Only a delivered order can be reviewed; one review per ordered product.';--> statement-breakpoint
COMMENT ON COLUMN public.product_reviews.rating IS '1 to 5, checked by the database';--> statement-breakpoint
COMMENT ON TABLE public.products IS 'The user seller_id sells the product name, of category category_id, at price, with stock_quantity left; it is active, archived or blocked.';--> statement-breakpoint
COMMENT ON COLUMN public.products.seller_id IS 'a hairdresser, or the owner of a salon';--> statement-breakpoint
COMMENT ON COLUMN public.products.price IS 'minor units; currency of the seller place';--> statement-breakpoint
COMMENT ON COLUMN public.products.status IS 'archived by the seller, blocked by an admin';--> statement-breakpoint
COMMENT ON TABLE public.profile_reminders IS 'The hairdresser user_id has been reminded sent_count times to complete their profile, the last time at last_sent_at. The job stops after the limit in the settings (module 13).';--> statement-breakpoint
COMMENT ON COLUMN public.profile_reminders.user_id IS 'a hairdresser';--> statement-breakpoint
COMMENT ON TABLE public.promo_code_redemptions IS 'The promo code promo_code_id was used on the reservation reservation_id and took amount off. One promo code per reservation.';--> statement-breakpoint
COMMENT ON COLUMN public.promo_code_redemptions.amount IS 'minor units taken off at the time';--> statement-breakpoint
COMMENT ON TABLE public.promo_codes IS 'The promo code code (named name) gives discount_value off, of the kind discount_type, at one salon or everywhere, from valid_from until valid_until, up to max_uses times. Created by an admin; the number of uses is counted, not stored.';--> statement-breakpoint
COMMENT ON COLUMN public.promo_codes.max_discount IS 'empty means no cap';--> statement-breakpoint
COMMENT ON COLUMN public.promo_codes.salon_id IS 'empty means it works everywhere';--> statement-breakpoint
COMMENT ON COLUMN public.promo_codes.max_uses IS 'empty means unlimited';--> statement-breakpoint
COMMENT ON COLUMN public.promo_codes.valid_until IS 'empty means no end date';--> statement-breakpoint
COMMENT ON TABLE public.referral_codes IS 'The client client_id shares the referral code code.';--> statement-breakpoint
COMMENT ON TABLE public.referrals IS 'The client referred_id signed up with the referral code of the client sponsor_id at referred_at. Points for it are loyalty_point_entries.';--> statement-breakpoint
COMMENT ON COLUMN public.referrals.referred_id IS 'a client can be referred only once';--> statement-breakpoint
COMMENT ON TABLE public.reschedule_proposals IS 'The hairdresser asked to move the reservation reservation_id to proposed_starts_at, for reason, and waits for the client. The reservation keeps its original time until the client accepts; accepting or refusing deletes the row.';--> statement-breakpoint
COMMENT ON TABLE public.reservation_cancellations IS 'The reservation reservation_id was cancelled by cancelled_by at cancelled_at, for reason. One row per cancelled reservation.';--> statement-breakpoint
COMMENT ON COLUMN public.reservation_cancellations.cancelled_by IS 'empty when the system cancelled it, e.g. nobody answered in time';--> statement-breakpoint
COMMENT ON TABLE public.reservation_searches IS 'The pending reservation reservation_id started looking for another hairdresser at started_at and keeps looking until search_until; it ended at closed_at with outcome. One search per reservation.';--> statement-breakpoint
COMMENT ON COLUMN public.reservation_searches.search_until IS 'the client is told the search lasts until then';--> statement-breakpoint
COMMENT ON COLUMN public.reservation_searches.closed_at IS 'empty while the search is open; set together with outcome';--> statement-breakpoint
COMMENT ON COLUMN public.reservation_searches.outcome IS 'empty while the search is open';--> statement-breakpoint
COMMENT ON TABLE public.reservations IS 'The client client_id booked the hairdresser hairdresser_id for the hairstyle hairstyle_id at starts_at, taking duration_minutes, for price plus travel_fee, in mode at place_id; it is pending, accepted, rescheduling, refused, cancelled, completed or no_show.';--> statement-breakpoint
COMMENT ON COLUMN public.reservations.client_id IS 'a user whose role is client';--> statement-breakpoint
COMMENT ON COLUMN public.reservations.salon_id IS 'set when booked at a salon, so the salon keeps its history if the hairdresser leaves';--> statement-breakpoint
COMMENT ON COLUMN public.reservations.starts_at IS 'UTC; shown in the timezone of the place';--> statement-breakpoint
COMMENT ON COLUMN public.reservations.duration_minutes IS 'agreed when booked, copied from the service';--> statement-breakpoint
COMMENT ON COLUMN public.reservations.price IS 'agreed when booked, minor units';--> statement-breakpoint
COMMENT ON COLUMN public.reservations.travel_fee IS 'minor units; 0 at the hairdresser place';--> statement-breakpoint
COMMENT ON COLUMN public.reservations.place_id IS 'where it happens: the client place for client_home, the hairdresser or salon place otherwise';--> statement-breakpoint
COMMENT ON TABLE public.review_replies IS 'The user replied_by answered the review review_id with body at replied_at. One reply per review.';--> statement-breakpoint
COMMENT ON COLUMN public.review_replies.replied_by IS 'the hairdresser, or the salon manager for a salon booking';--> statement-breakpoint
COMMENT ON TABLE public.reviews IS 'The client of the reservation reservation_id rated it rating out of 5 and wrote comment at created_at. One review per reservation; the client can edit it.';--> statement-breakpoint
COMMENT ON COLUMN public.reviews.reservation_id IS 'only a completed reservation can be reviewed; the backend checks it';--> statement-breakpoint
COMMENT ON COLUMN public.reviews.rating IS '1 to 5, checked by the database';--> statement-breakpoint
COMMENT ON TABLE public.roles IS 'The role identified by id is called name. Permissions can be attached to it later.';--> statement-breakpoint
COMMENT ON COLUMN public.roles.id IS 'small integer key: a short fixed lookup, no need for a UUID';--> statement-breakpoint
COMMENT ON COLUMN public.roles.name IS 'client, hairdresser, salon_owner, admin, super_admin';--> statement-breakpoint
COMMENT ON TABLE public.salon_invitations IS 'The salon salon_id invited the hairdresser hairdresser_id, through invited_by, until expires_at. The row is deleted when accepted or declined; accepting creates a salon_members row.';--> statement-breakpoint
COMMENT ON TABLE public.salon_members IS 'The hairdresser hairdresser_id works at salon_id as staff_role_id, is pending, active or suspended, and joined at joined_at. Leaving deletes the row; who changed whose role goes to the audit log (module 13).';--> statement-breakpoint
COMMENT ON COLUMN public.salon_members.hairdresser_id IS 'a hairdresser is in at most one salon';--> statement-breakpoint
COMMENT ON TABLE public.salon_photos IS 'The photo file_id is in the gallery of salon_id. Shown in order of upload.';--> statement-breakpoint
COMMENT ON TABLE public.salon_service_hairdressers IS 'The salon hairdresser hairdresser_id performs the salon service service_id for price, taking duration_minutes.';--> statement-breakpoint
COMMENT ON COLUMN public.salon_service_hairdressers.hairdresser_id IS 'a member of the same salon, checked by the backend';--> statement-breakpoint
COMMENT ON COLUMN public.salon_service_hairdressers.price IS 'copied from the salon service when assigned, editable per hairdresser';--> statement-breakpoint
COMMENT ON COLUMN public.salon_service_hairdressers.duration_minutes IS 'copied when assigned, editable';--> statement-breakpoint
COMMENT ON TABLE public.salon_services IS 'The salon salon_id does the hairstyle hairstyle_id for price, taking duration_minutes.';--> statement-breakpoint
COMMENT ON COLUMN public.salon_services.price IS 'minor units, in the currency of the salon country; the default for its hairdressers';--> statement-breakpoint
COMMENT ON TABLE public.salons IS 'The salon id is called name, is owned by owner_id, is reached on phone and email, stands at place_id, keeps its opening hours in calendar_id and is active, suspended or closed.';--> statement-breakpoint
COMMENT ON COLUMN public.salons.owner_id IS 'a user whose role is salon_owner';--> statement-breakpoint
COMMENT ON COLUMN public.salons.calendar_id IS 'its opening hours, module 5';--> statement-breakpoint
COMMENT ON COLUMN public.salons.logo_file_id IS 'was pp_link';--> statement-breakpoint
COMMENT ON COLUMN public.salons.cover_file_id IS 'was cover_link';--> statement-breakpoint
COMMENT ON TABLE public.search_offers IS 'The hairdresser hairdresser_id was asked to take the reservation reservation_id; they are waiting, accepted, declined, were chosen by the client, or the search closed. The offer keeps the original time; distance is computed from places, not stored.';--> statement-breakpoint
COMMENT ON COLUMN public.search_offers.answered_at IS 'empty until the hairdresser accepts or declines';--> statement-breakpoint
COMMENT ON COLUMN public.search_offers.new_reservation_id IS 'only for the hairdresser the client chose: the reservation created for them';--> statement-breakpoint
COMMENT ON TABLE public.settings IS 'The setting key currently has the value value, last changed by updated_by at updated_at.';--> statement-breakpoint
COMMENT ON COLUMN public.settings.key IS 'e.g. penalty.threshold';--> statement-breakpoint
COMMENT ON COLUMN public.settings.value IS 'a number, a switch, a time or a short list; the type depends on the key and is checked by the code';--> statement-breakpoint
COMMENT ON COLUMN public.settings.updated_by IS 'empty for the value the system started with';--> statement-breakpoint
COMMENT ON TABLE public.social_logins IS 'The user user_id signs in as provider_user_id at provider (Google, Apple).';--> statement-breakpoint
COMMENT ON TABLE public.staff_roles IS 'The staff role id is called name. Used inside a salon.';--> statement-breakpoint
COMMENT ON COLUMN public.staff_roles.name IS 'manager, senior_stylist, stylist, junior_stylist, apprentice';--> statement-breakpoint
COMMENT ON TABLE public.subscriptions IS 'The user user_id subscribed to the plan plan_id as Stripe subscription stripe_subscription_id; it is in status and covers current_period_start to current_period_end. A user has at most one live subscription (not canceled).';--> statement-breakpoint
COMMENT ON COLUMN public.subscriptions.cancel_at_period_end IS 'the user asked to stop at the end of the paid period';--> statement-breakpoint
COMMENT ON TABLE public.time_off IS 'The hairdresser hairdresser_id asked for time off of type from from_date to to_date, for reason; it is pending, approved or rejected by reviewed_by. Approved time off blocks the days. A day off a hairdresser sets alone, with no approval, is a day off in their calendar.';--> statement-breakpoint
COMMENT ON COLUMN public.time_off.hairdresser_id IS 'a salon hairdresser, as in the app';--> statement-breakpoint
COMMENT ON COLUMN public.time_off.reviewed_by IS 'empty while pending';--> statement-breakpoint
COMMENT ON TABLE public.user_profiles IS 'The user user_id is called first_name last_name, can be called on phone, lives in country_code, reads the app in language and may have an avatar.';--> statement-breakpoint
COMMENT ON COLUMN public.user_profiles.phone IS 'E.164, e.g. +237650000000; not unique, families share phones';--> statement-breakpoint
COMMENT ON COLUMN public.user_profiles.country_code IS 'FK to countries.code, module 2';--> statement-breakpoint
COMMENT ON COLUMN public.user_profiles.avatar_file_id IS 'empty means the app shows initials';--> statement-breakpoint
COMMENT ON TABLE public.users IS 'The user identified by id has the role role_id, signs in with email (verified or not) and password_hash, is active, suspended (until suspended_until) or blocked, and registered at created_at. Who blocked whom and why goes to the audit log in module 13.';--> statement-breakpoint
COMMENT ON COLUMN public.users.id IS 'UUIDv7';--> statement-breakpoint
COMMENT ON COLUMN public.users.email IS 'case-insensitive; used to sign in';--> statement-breakpoint
COMMENT ON COLUMN public.users.role_id IS 'exactly one role per user';--> statement-breakpoint
COMMENT ON COLUMN public.users.password_hash IS 'argon2id; empty for users who only sign in with Google or Apple';--> statement-breakpoint
COMMENT ON COLUMN public.users.suspended_until IS 'only set while status is suspended';--> statement-breakpoint
COMMENT ON TABLE public.verification_codes IS 'The user user_id was sent a secret for purpose, valid until expires_at. Asking again replaces it; using it deletes the row.';--> statement-breakpoint
COMMENT ON COLUMN public.verification_codes.purpose IS 'email_confirmation (6-digit code) or password_reset (link token)';--> statement-breakpoint
COMMENT ON COLUMN public.verification_codes.secret_hash IS 'hash of the code or the token, never the secret itself';--> statement-breakpoint
COMMENT ON COLUMN public.verification_codes.wrong_attempts IS 'locked after 5 wrong codes';
