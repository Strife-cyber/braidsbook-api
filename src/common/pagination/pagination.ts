import { type AnyColumn, asc, desc, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { AppError } from '../errors/app-error.js';

export const paginationQuerySchema = z.object({
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
export type Page<T> = { items: T[]; total: number; hasNext: boolean };

export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), total: z.number().int(), hasNext: z.boolean() });
}

export function makePage<T>(items: T[], total: number, pagination: PaginationQuery): Page<T> {
  return {
    items,
    total,
    hasNext: pagination.offset + items.length < total,
  };
}

export function orderByWithTiebreaker(
  allowed: Record<string, AnyColumn>,
  idColumn: AnyColumn,
  sort?: string,
  descending = false,
): SQL[] {
  const orderExpression = (column: AnyColumn) => (descending ? desc(column) : asc(column));
  if (sort === undefined) return [orderExpression(idColumn)];

  const column = allowed[sort];
  if (column === undefined) {
    throw new AppError('common.validation_failed', { field: 'sort' });
  }

  const expressions: SQL[] = [orderExpression(column)];
  if (column !== idColumn) expressions.push(orderExpression(idColumn));
  return expressions;
}
