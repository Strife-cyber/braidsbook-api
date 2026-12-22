import { type AnyColumn, ilike, type SQL } from 'drizzle-orm';

// Case-insensitive "contains". A typed % or _ is a character, not a wildcard.
export function contains(value: AnyColumn | SQL, text: string): SQL {
  return ilike(value as AnyColumn, `%${text.replace(/[\\%_]/g, '\\$&')}%`);
}
