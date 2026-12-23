import type { OpenAPIObject } from '@nestjs/swagger';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { buildOpenApi, operationsOf } from '../src/openapi/document.js';

type Node = Record<string, unknown>;

let document: OpenAPIObject;
let close: () => Promise<void>;

beforeAll(async () => {
  const app = await createApp(false);
  await app.init();
  document = buildOpenApi(app);
  close = () => app.close();
});
afterAll(() => close());

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null;

// Objects and enums written where they are used, instead of by name.
function unnamed(value: unknown, path: string): string[] {
  if (!isNode(value)) return [];
  const here = 'properties' in value || 'enum' in value ? [path] : [];
  return [...here, ...inside(value, path)];
}
const inside = (node: Node, path: string) =>
  Object.entries(node).flatMap(([key, child]) =>
    key === 'properties' && isNode(child)
      ? Object.entries(child).flatMap(([name, field]) => unnamed(field, `${path}.${name}`))
      : unnamed(child, path),
  );

describe('openapi document', () => {
  it('names every object and enum: add .meta({ id }) to the schema', () => {
    const schemas = Object.entries(document.components?.schemas ?? {});
    expect(schemas.length).toBeGreaterThan(100);
    expect(schemas.flatMap(([name, schema]) => inside(schema as Node, name))).toEqual([]);
    expect(unnamed(document.paths, 'paths')).toEqual([]);
  });

  it('ends the names of objects and lists in Dto, and no others', () => {
    for (const [name, schema] of Object.entries(document.components?.schemas ?? {})) {
      const isEnum = 'enum' in schema;
      expect(name.endsWith('Dto'), name).toBe(!isEnum);
      if (!isEnum)
        expect(schema, name).toHaveProperty('type', expect.stringMatching(/object|array/));
    }
  });

  it('gives each method of a tag its own name', () => {
    const names = operationsOf(document).map(({ tags, operationId }) => {
      expect(tags, operationId).toHaveLength(1);
      return `${tags?.[0]}.${operationId?.split('_')[1]}`;
    });
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
  });

  it('says which routes need a token, and how errors look', () => {
    const operation = (id: string) =>
      operationsOf(document).find(({ operationId }) => operationId === id);
    expect(operation('Login_login')?.security).toEqual([]);
    expect(operation('Profile_read')?.security).toEqual([{ bearer: [] }]);
    expect(JSON.stringify(document)).not.toContain('x-public');
    for (const { responses } of operationsOf(document)) {
      expect(responses).toHaveProperty(['default', 'content', 'application/problem+json']);
    }
  });
});
