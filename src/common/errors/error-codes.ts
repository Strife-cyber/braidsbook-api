export const ERROR_STATUS = {
  'validation.failed': 400,
  'auth.unauthenticated': 401,
  'auth.forbidden': 403,
  'common.notFound': 404,
  'common.rateLimited': 429,
  'common.internal': 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;
