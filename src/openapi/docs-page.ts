import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { SwaggerModule } from '@nestjs/swagger';
import type { Env } from '../config/env.js';
import { buildOpenApi } from './document.js';

// For developers: production does not describe itself to everyone.
export function serveDocs(app: NestFastifyApplication, env: Pick<Env, 'NODE_ENV'>): void {
  if (env.NODE_ENV === 'production') return;
  SwaggerModule.setup('docs', app, buildOpenApi(app));
}
