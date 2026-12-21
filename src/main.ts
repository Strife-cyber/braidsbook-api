import 'reflect-metadata';
import { SwaggerModule } from '@nestjs/swagger';
import { buildOpenApi, createApp } from './app.js';
import { loadEnv } from './config/env.js';

const env = loadEnv();
const app = await createApp();
SwaggerModule.setup('docs', app, buildOpenApi(app));
await app.listen({ port: env.PORT, host: '0.0.0.0' });
