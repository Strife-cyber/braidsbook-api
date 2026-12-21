import { z } from 'zod';

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;

export const pageQuerySchema = z.object({
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
});
export type PageQuery = z.infer<typeof pageQuerySchema>;

export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), total: z.number().int(), hasNext: z.boolean() });
}
export type Page<T> = { items: T[]; total: number; hasNext: boolean };

export function toPage<T>(items: T[], total: number, query: PageQuery): Page<T> {
  return { items, total, hasNext: query.offset + items.length < total };
}

export type SortDirection = 'asc' | 'desc';

// Builds the sort query for one endpoint: only whitelisted fields are accepted, e.g. "name:asc".
export function sortSchema<const F extends readonly [string, ...string[]]>(fields: F) {
  return z
    .string()
    .regex(/^[a-zA-Z]+:(asc|desc)$/)
    .transform((value) => {
      const [field, direction] = value.split(':') as [string, SortDirection];
      return { field, direction };
    })
    .refine((sort): sort is { field: F[number]; direction: SortDirection } =>
      fields.includes(sort.field),
    );
}

// Callers append this to every ORDER BY so pages never skip or repeat rows.
export const SORT_TIEBREAKER = 'id';
