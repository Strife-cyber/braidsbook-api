export const UNIQUE_VIOLATION = '23505';
export const EXCLUSION_VIOLATION = '23P01';

// Drizzle wraps the driver's error; both shapes occur.
export function isDbError(error: unknown, code: string): boolean {
  const cause = (error as { cause?: { code?: string } } | null)?.cause;
  return (error as { code?: string } | null)?.code === code || cause?.code === code;
}
