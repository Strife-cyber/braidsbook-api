import type { MessageKey } from './fr.js';

export const en = {
  'problem.auth.invalid_credentials.title': 'Sign-in failed',
  'problem.auth.invalid_credentials.detail': 'The provided credentials are incorrect.',
  'problem.auth.unauthenticated.title': 'Sign-in required',
  'problem.auth.unauthenticated.detail': 'Sign in to continue.',
  'problem.auth.forbidden.title': 'Access forbidden',
  'problem.auth.forbidden.detail': 'You are not allowed to perform this action.',
  'problem.common.not_found.title': 'Resource not found',
  'problem.common.not_found.detail': 'The requested resource was not found.',
  'problem.common.validation_failed.title': 'Validation failed',
  'problem.common.validation_failed.detail': 'Some fields are invalid.',
  'problem.reservation.overlap.title': 'Time slot unavailable',
  'problem.reservation.overlap.detail': 'This time slot overlaps an existing reservation.',
  'problem.common.too_many_requests.title': 'Too many requests',
  'problem.common.too_many_requests.detail': 'Please wait before trying again.',
  'problem.common.internal.title': 'Internal error',
  'problem.common.internal.detail': 'An unexpected error occurred.',
  'validation.field_invalid': 'The field {field} is invalid.',
} satisfies Record<MessageKey, string>;
