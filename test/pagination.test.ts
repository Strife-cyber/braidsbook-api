import type { SQL } from 'drizzle-orm';
import { integer, PgDialect, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { expect, test } from 'vitest';
import { AppError } from '../src/common/errors/app-error.js';
import {
  makePage,
  orderByWithTiebreaker,
  paginationQuerySchema,
} from '../src/common/pagination/pagination.js';

const rows = pgTable('pagination_rows', {
  id: uuid('id').primaryKey(),
  name: text('name'),
  rating: integer('rating'),
});

const dialect = new PgDialect();

function compile(expression: SQL | undefined): string {
  if (expression === undefined) throw new Error('Missing order expression');
  return dialect.sqlToQuery(expression).sql;
}

test('paginationQuerySchema coerces query strings and applies defaults and caps', () => {
  expect(paginationQuerySchema.parse({})).toEqual({ offset: 0, limit: 50 });
  expect(paginationQuerySchema.parse({ offset: '20', limit: '25' })).toEqual({
    offset: 20,
    limit: 25,
  });
  expect(paginationQuerySchema.safeParse({ limit: '200' }).success).toBe(true);
  expect(paginationQuerySchema.safeParse({ limit: '201' }).success).toBe(false);
  expect(paginationQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
  expect(paginationQuerySchema.safeParse({ offset: '-1' }).success).toBe(false);
});

test('makePage computes hasNext from the offset, page size and total', () => {
  expect(makePage([1, 2], 5, { offset: 0, limit: 2 })).toEqual({
    items: [1, 2],
    total: 5,
    hasNext: true,
  });
  expect(makePage([5], 5, { offset: 4, limit: 2 }).hasNext).toBe(false);
  expect(makePage([], 0, { offset: 0, limit: 50 }).hasNext).toBe(false);
});

test('orderByWithTiebreaker orders a whitelisted field then the id', () => {
  const expressions = orderByWithTiebreaker(
    { name: rows.name, rating: rows.rating },
    rows.id,
    'name',
  );
  expect(expressions).toHaveLength(2);
  expect(compile(expressions[0])).toBe('"pagination_rows"."name" asc');
  expect(compile(expressions[1])).toBe('"pagination_rows"."id" asc');
});

test('orderByWithTiebreaker can descend and defaults to the id', () => {
  const descending = orderByWithTiebreaker({ rating: rows.rating }, rows.id, 'rating', true);
  expect(compile(descending[0])).toBe('"pagination_rows"."rating" desc');
  expect(compile(descending[1])).toBe('"pagination_rows"."id" desc');

  const fallback = orderByWithTiebreaker({ rating: rows.rating }, rows.id);
  expect(fallback).toHaveLength(1);
  expect(compile(fallback[0])).toBe('"pagination_rows"."id" asc');

  const backwards = orderByWithTiebreaker({ rating: rows.rating }, rows.id, undefined, true);
  expect(compile(backwards[0])).toBe('"pagination_rows"."id" desc');
});

test('orderByWithTiebreaker does not duplicate the id when it is the sort', () => {
  const expressions = orderByWithTiebreaker({ id: rows.id }, rows.id, 'id');
  expect(expressions).toHaveLength(1);
  expect(compile(expressions[0])).toBe('"pagination_rows"."id" asc');
});

test('orderByWithTiebreaker rejects an unknown sort field', () => {
  let error: unknown;
  try {
    orderByWithTiebreaker({ name: rows.name }, rows.id, 'password');
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(AppError);
  if (error instanceof AppError) {
    expect(error.code).toBe('common.validation_failed');
    expect(error.params).toEqual({ field: 'sort' });
  }
});
