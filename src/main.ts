import 'reflect-metadata';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { serveDocs } from './openapi/docs-page.js';

const env = loadEnv();
const app = await createApp();
serveDocs(app, env);
await app.listen({ port: env.PORT, host: '0.0.0.0' });
