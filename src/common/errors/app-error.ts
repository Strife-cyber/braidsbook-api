import type { ErrorCode } from './error-codes.js';

export type FieldError = { field: string; code: string; message: string };

export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly fields: FieldError[] = [],
  ) {
    super(code);
  }
}
