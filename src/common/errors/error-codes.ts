export const ERROR_CODES = {
  'auth.invalid_credentials': { status: 401 },
  'auth.unauthenticated': { status: 401 },
  'auth.forbidden': { status: 403 },
  'common.not_found': { status: 404 },
  'common.validation_failed': { status: 422 },
  'auth.email_taken': { status: 409 },
  'auth.email_already_verified': { status: 409 },
  'auth.verification_code_invalid': { status: 422 },
  'auth.invalid_social_token': { status: 401 },
  'auth.social_provider_unsupported': { status: 422 },
  'auth.social_email_unverified': { status: 422 },
  'auth.social_signup_required': { status: 404 },
  'auth.account_suspended': { status: 403 },
  'auth.account_blocked': { status: 403 },
  'registration.country_unsupported': { status: 422 },
  'registration.unknown_hairstyle': { status: 422 },
  'registration.currency_mismatch': { status: 422 },
  'reservation.overlap': { status: 409 },
  'common.too_many_requests': { status: 429 },
  'common.internal': { status: 500 },
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;
