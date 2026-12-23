import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { createApp } from '../app.js';
import { buildOpenApi } from './document.js';

// Writes openapi.json, the input of the generated Dart client. Needs no database connection.
process.env.DATABASE_URL ??= 'postgres://unused:unused@localhost:5432/unused';
process.env.JWT_SECRET ??= 'openapi-generation-only-not-a-real-secret';
process.env.JOBS_WORKER = 'false';
const app = await createApp(false);
await app.init();
writeFileSync('openapi.json', `${JSON.stringify(buildOpenApi(app), null, 2)}\n`);
await app.close();
console.log('Wrote openapi.json');
