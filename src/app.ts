import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { AppModule } from './app.module.js';
import { type Env, loadEnv } from './config/env.js';
import { ENV } from './db/db.module.js';

export const API_PREFIX = 'api/v2';

export async function createApp(logger: boolean | undefined = undefined) {
  const hops = loadEnv().TRUST_PROXY_HOPS;
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ trustProxy: (_address, hop) => hop < hops }),
    {
      ...(logger === false ? { logger: false } : {}),
    },
  );
  app.setGlobalPrefix(API_PREFIX);
  const { WEB_ORIGINS: origin } = app.get<Env>(ENV);
  if (origin.length > 0) {
    // People sign in with a token, never a cookie, so credentials stay off.
    app.enableCors({
      origin,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      exposedHeaders: ['retry-after'],
      maxAge: 3600,
    });
  }
  // LiveKit signs the exact text it sends, so it is kept as it came.
  app
    .getHttpAdapter()
    .getInstance()
    .addContentTypeParser(
      'application/webhook+json',
      { parseAs: 'string' },
      (_request, body, done) => done(null, body),
    );
  app.enableShutdownHooks();
  return app;
}

export function buildOpenApi(app: NestFastifyApplication) {
  const config = new DocumentBuilder()
    .setTitle('Braidsbook API')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  return cleanupOpenApiDoc(SwaggerModule.createDocument(app, config));
}
