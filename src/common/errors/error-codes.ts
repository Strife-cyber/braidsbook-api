export const ERROR_CODES = {
  'auth.invalid_credentials': { status: 401 },
  'auth.unauthenticated': { status: 401 },
  'auth.forbidden': { status: 403 },
  'common.not_found': { status: 404 },
  'common.validation_failed': { status: 422 },
  'reservation.overlap': { status: 409 },
  'common.too_many_requests': { status: 429 },
  'common.internal': { status: 500 },
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;
