import 'reflect-metadata';
import { SwaggerModule } from '@nestjs/swagger';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { buildOpenApi } from './openapi/document.js';

const env = loadEnv();
const app = await createApp();
SwaggerModule.setup('docs', app, buildOpenApi(app));
await app.listen({ port: env.PORT, host: '0.0.0.0' });
