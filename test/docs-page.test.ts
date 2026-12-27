import 'reflect-metadata';
import { expect, test } from 'vitest';
import { createApp } from '../src/app.js';
import { serveDocs } from '../src/openapi/docs-page.js';

test('the API docs are for developers, not for production', async () => {
  for (const [NODE_ENV, status] of [
    ['development', 200],
    ['production', 404],
  ] as const) {
    const app = await createApp(false);
    serveDocs(app, { NODE_ENV });
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    for (const url of ['/docs', '/docs-json']) {
      expect((await app.inject({ method: 'GET', url })).statusCode, NODE_ENV).toBe(status);
    }
    await app.close();
  }
});
