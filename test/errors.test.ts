import 'reflect-metadata';
import { Body, Controller, Get, Module, Post } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { createZodDto, ZodValidationPipe } from 'nestjs-zod';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { z } from 'zod';
import { AppError } from '../src/common/errors/app-error.js';
import { ProblemFilter } from '../src/common/errors/problem-filter.js';

class BodyDto extends createZodDto(z.object({ email: z.string().email() })) {}

@Controller('t')
class TestController {
  @Get('missing')
  missing(): never {
    throw new AppError('common.notFound');
  }

  @Get('boom')
  boom(): never {
    throw new Error('secret detail');
  }

  @Post('body')
  body(@Body() _body: BodyDto): void {}
}

@Module({
  controllers: [TestController],
  providers: [
    { provide: APP_FILTER, useClass: ProblemFilter },
    { provide: APP_PIPE, useClass: ZodValidationPipe },
  ],
})
class TestModule {}

let app: NestFastifyApplication;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [TestModule] }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app.close();
});

test('an AppError renders as problem+json in the default language (fr)', async () => {
  const res = await app.inject({ method: 'GET', url: '/t/missing' });
  expect(res.statusCode).toBe(404);
  expect(res.headers['content-type']).toContain('application/problem+json');
  expect(res.json()).toMatchObject({
    code: 'common.notFound',
    status: 404,
    title: 'Ressource introuvable.',
  });
});

test('Accept-Language selects english', async () => {
  const res = await app.inject({
    method: 'GET',
    url: '/t/missing',
    headers: { 'accept-language': 'en-CA,en;q=0.9' },
  });
  expect(res.json().title).toBe('Resource not found.');
});

test('validation errors list each field', async () => {
  const res = await app.inject({ method: 'POST', url: '/t/body', payload: { email: 'nope' } });
  expect(res.statusCode).toBe(400);
  const body = res.json();
  expect(body.code).toBe('validation.failed');
  expect(body.errors[0]).toMatchObject({ field: 'email' });
});

test('unexpected errors do not leak details', async () => {
  const res = await app.inject({ method: 'GET', url: '/t/boom' });
  expect(res.statusCode).toBe(500);
  expect(res.body).not.toContain('secret detail');
  expect(res.json().code).toBe('common.internal');
});
