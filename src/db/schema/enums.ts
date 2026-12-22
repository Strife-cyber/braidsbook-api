import { pgEnum } from 'drizzle-orm/pg-core';

// The fixed lists of the schema, grouped by the module that uses them.

// 01-identity
export const language = pgEnum('language', ['fr', 'en']);
export const socialProvider = pgEnum('social_provider', ['google', 'apple', 'facebook']);
export const userStatus = pgEnum('user_status', ['active', 'suspended', 'blocked', 'deleted']);
export const verificationPurpose = pgEnum('verification_purpose', [
  'email_confirmation',
  'password_reset',
]);

export const adminLevel = pgEnum('admin_level', ['admin', 'super_admin']);

// 03-professionals
export const memberStatus = pgEnum('member_status', ['pending', 'active', 'suspended']);
export const salonStatus = pgEnum('salon_status', ['active', 'suspended', 'closed']);
export const serviceMode = pgEnum('service_mode', ['client_home', 'pro_place', 'both']);

// 04-catalogue
export const hairstyleType = pgEnum('hairstyle_type', ['braided', 'unbraided', 'other']);

// 05-availability
export const timeOffStatus = pgEnum('time_off_status', ['pending', 'approved', 'rejected']);
export const timeOffType = pgEnum('time_off_type', ['vacation', 'sick', 'personal', 'other']);
export const weekday = pgEnum('weekday', [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
]);

// 06-booking
export const bookingMode = pgEnum('booking_mode', ['client_home', 'pro_place']);
export const offerStatus = pgEnum('offer_status', [
  'waiting',
  'accepted',
  'declined',
  'chosen',
  'closed',
]);
export const reservationStatus = pgEnum('reservation_status', [
  'pending',
  'accepted',
  'rescheduling',
  'refused',
  'cancelled',
  'completed',
  'no_show',
]);
export const searchOutcome = pgEnum('search_outcome', [
  'client_chose',
  'original_answered',
  'expired',
  'nobody_found',
  'cancelled',
]);

// 08-marketing
export const discountType = pgEnum('discount_type', ['percentage', 'fixed']);
export const pointReason = pgEnum('point_reason', [
  'registration',
  'booking',
  'review',
  'referral_signup',
  'referral_first_booking',
  'coupon',
]);

// 09-messaging
export const callKind = pgEnum('call_kind', ['audio', 'video']);

// 10-notifications
export const devicePlatform = pgEnum('device_platform', ['android', 'ios', 'web']);
export const notificationKind = pgEnum('notification_kind', [
  'appointment_requested',
  'appointment_accepted',
  'appointment_refused',
  'appointment_cancelled',
  'appointment_reminder',
  'reschedule_proposed',
  'service_ended',
  'offer_received',
  'offer_accepted',
  'offer_chosen',
  'search_closed',
]);

// 11-subscriptions
export const planResource = pgEnum('plan_resource', [
  'monthly_reservations',
  'services',
  'photos',
  'team_members',
]);
export const subscriptionStatus = pgEnum('subscription_status', [
  'incomplete',
  'trialing',
  'active',
  'past_due',
  'unpaid',
  'canceled',
]);

// 12-shop
export const fulfillment = pgEnum('fulfillment', ['pickup', 'delivery']);
export const orderStatus = pgEnum('order_status', [
  'pending',
  'confirmed',
  'ready',
  'delivered',
  'cancelled',
]);
export const productStatus = pgEnum('product_status', ['active', 'archived', 'blocked']);
