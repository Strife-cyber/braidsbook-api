import 'reflect-metadata';
import {
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Module,
  Param,
  Post,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { createZodDto } from 'nestjs-zod';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { z } from 'zod';
import { API_PREFIX } from '../src/app.js';
import { AppModule } from '../src/app.module.js';
import { Public } from '../src/auth/auth.decorators.js';
import { AppError } from '../src/common/errors/app-error.js';
import { ERROR_CODES } from '../src/common/errors/error-codes.js';

class ValidationDto extends createZodDto(
  z.object({
    name: z.string().min(2),
    owner: z.object({ email: z.email() }),
  }),
) {}

@Public()
@Controller('problem-test')
class ProblemTestController {
  @Get('app-error')
  appError(): never {
    throw new AppError('reservation.overlap');
  }

  @Get('forbidden')
  forbidden(): never {
    throw new HttpException('hidden reason', HttpStatus.FORBIDDEN);
  }

  @Get('plain-error')
  plainError(): never {
    throw new Error('secret internal detail');
  }

  @Get('http/:status')
  httpStatus(@Param('status') status: string): never {
    throw new HttpException('hidden reason', Number.parseInt(status, 10));
  }

  @Post('validation')
  validation(@Body() body: ValidationDto) {
    return { name: body.name };
  }
}

@Module({
  imports: [AppModule],
  controllers: [ProblemTestController],
})
class ProblemTestModule {}

let app: NestFastifyApplication;

beforeAll(async () => {
  app = await NestFactory.create<NestFastifyApplication>(ProblemTestModule, new FastifyAdapter(), {
    logger: false,
  });
  app.setGlobalPrefix(API_PREFIX);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app.close();
});

test('error codes carry their HTTP statuses', () => {
  expect(ERROR_CODES).toEqual({
    'auth.invalid_credentials': { status: 401 },
    'auth.unauthenticated': { status: 401 },
    'auth.email_taken': { status: 409 },
    'auth.password_incorrect': { status: 403 },
    'account.deletion_blocked': { status: 409 },
    'auth.email_already_verified': { status: 409 },
    'auth.verification_code_invalid': { status: 422 },
    'auth.invalid_social_token': { status: 401 },
    'auth.social_provider_unsupported': { status: 422 },
    'auth.social_email_unverified': { status: 422 },
    'auth.social_signup_required': { status: 404 },
    'auth.account_suspended': { status: 403 },
    'auth.account_blocked': { status: 403 },
    'registration.country_unsupported': { status: 422 },
    'registration.unknown_hairstyle': { status: 422 },
    'registration.currency_mismatch': { status: 422 },
    'auth.forbidden': { status: 403 },
    'common.not_found': { status: 404 },
    'common.validation_failed': { status: 422 },
    'reservation.overlap': { status: 409 },
    'reservation.time_unavailable': { status: 409 },
    'reservation.status_conflict': { status: 409 },
    'reservation.already_started': { status: 409 },
    'reservation.not_started': { status: 409 },
    'reservation.hairdresser_full': { status: 409 },
    'reservation.mode_unavailable': { status: 422 },
    'reservation.home_required': { status: 422 },
    'reservation.home_too_far': { status: 422 },
    'search.closed': { status: 409 },
    'search.already_answered': { status: 409 },
    'search.offer_unavailable': { status: 409 },
    'loyalty.not_enough_points': { status: 409 },
    'service.managed_by_salon': { status: 409 },
    'service.already_offered': { status: 409 },
    'service.already_proposed': { status: 409 },
    'service.official_hairstyle': { status: 409 },
    'profile.currency_change': { status: 409 },
    'salon.currency_change': { status: 409 },
    'salon.already_invited': { status: 409 },
    'salon.already_in_a_team': { status: 409 },
    'salon.invitation_invalid': { status: 404 },
    'salon.team_full': { status: 409 },
    'salon.member_status_conflict': { status: 409 },
    'time_off.no_salon': { status: 409 },
    'time_off.overlap': { status: 409 },
    'time_off.already_answered': { status: 409 },
    'product.blocked': { status: 409 },
    'product.already_ordered': { status: 409 },
    'product.unknown_category': { status: 422 },
    'order.product_unavailable': { status: 409 },
    'order.out_of_stock': { status: 409 },
    'order.several_sellers': { status: 422 },
    'order.own_product': { status: 422 },
    'order.other_country': { status: 422 },
    'order.status_conflict': { status: 409 },
    'product.not_received': { status: 409 },
    'product.category_in_use': { status: 409 },
    'product.category_exists': { status: 409 },
    'promo_code.exists': { status: 409 },
    'promo_code.in_use': { status: 409 },
    'contact.unavailable': { status: 503 },
    'website.slug_taken': { status: 409 },
    'hairstyle.exists': { status: 409 },
    'hairstyle.in_use': { status: 409 },
    'plan.exists': { status: 409 },
    'plan.in_use': { status: 409 },
    'plan.free_is_fixed': { status: 409 },
    'plan.limit_reached': { status: 403 },
    'file.too_large': { status: 413 },
    'file.wrong_type': { status: 422 },
    'file.not_uploaded': { status: 409 },
    'plan.upgrade_required': { status: 403 },
    'discount.invalid': { status: 422 },
    'discount.wrong_currency': { status: 422 },
    'discount.minimum_not_reached': { status: 422 },
    'call.in_progress': { status: 409 },
    'call.already_answered': { status: 409 },
    'call.ended': { status: 409 },
    'call.unavailable': { status: 503 },
    'common.too_many_requests': { status: 429 },
    'common.internal': { status: 500 },
  });
});

test('AppError exposes its machine status and interpolation params', () => {
  const error = new AppError('reservation.overlap', { startsAt: '2027-01-10T10:00:00Z' });
  expect(error.status).toBe(409);
  expect(error.message).toBe('reservation.overlap');
  expect(error.params).toEqual({ startsAt: '2027-01-10T10:00:00Z' });
});

test('an AppError renders a complete English problem+json body', async () => {
  const res = await app.inject({
    method: 'GET',
    url: '/api/v2/problem-test/app-error',
    headers: { 'accept-language': 'en-CA,en;q=0.8' },
  });

  expect(res.statusCode).toBe(409);
  expect(res.headers['content-type']).toContain('application/problem+json');
  expect(res.json()).toEqual({
    type: 'urn:braidsbook:problem:reservation.overlap',
    title: 'Time slot unavailable',
    status: 409,
    detail: 'This time slot overlaps an existing reservation.',
    code: 'reservation.overlap',
    instance: '/api/v2/problem-test/app-error',
    requestId: expect.any(String),
  });
});

test('the same problem is translated into French by default', async () => {
  const res = await app.inject({ method: 'GET', url: '/api/v2/problem-test/app-error' });
  expect(res.json().title).toBe('Créneau indisponible');
  expect(res.json().detail).toBe('Ce créneau chevauche une réservation existante.');
});

test('zod validation renders one localized entry per issue with dotted fields', async () => {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v2/problem-test/validation',
    headers: { 'accept-language': 'en', 'content-type': 'application/json' },
    payload: { name: 'x', owner: { email: 'not-an-email' } },
  });

  expect(res.statusCode).toBe(422);
  expect(res.headers['content-type']).toContain('application/problem+json');
  const body = res.json();
  expect(body.code).toBe('common.validation_failed');
  expect(body.title).toBe('Validation failed');
  expect(body.errors).toEqual([
    { field: 'name', code: 'too_small', message: 'The field name is invalid.' },
    {
      field: 'owner.email',
      code: 'invalid_format',
      message: 'The field owner.email is invalid.',
    },
  ]);
});

test('zod validation field messages are translated into French', async () => {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v2/problem-test/validation',
    headers: { 'content-type': 'application/json' },
    payload: { name: 'x', owner: { email: 'not-an-email' } },
  });

  expect(res.statusCode).toBe(422);
  expect(res.json().errors[0].message).toBe('Le champ name est invalide.');
});

test('an HttpException uses its common problem code without leaking', async () => {
  const res = await app.inject({
    method: 'GET',
    url: '/api/v2/problem-test/forbidden',
    headers: { 'accept-language': 'en' },
  });

  expect(res.statusCode).toBe(403);
  expect(res.json().code).toBe('auth.forbidden');
  expect(res.json().detail).toBe('You are not allowed to perform this action.');
  expect(res.body).not.toContain('hidden reason');
});

test('Nest HttpException statuses map to problem codes and others are generic', async () => {
  const cases = [
    [401, 'auth.invalid_credentials', 401],
    [403, 'auth.forbidden', 403],
    [404, 'common.not_found', 404],
    [429, 'common.too_many_requests', 429],
    [418, 'common.internal', 500],
  ] as const;

  for (const [thrownStatus, code, expectedStatus] of cases) {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v2/problem-test/http/${thrownStatus}`,
    });
    expect(res.statusCode).toBe(expectedStatus);
    expect(res.json().code).toBe(code);
    expect(res.body).not.toContain('hidden reason');
  }
});

test('a plain error is a generic 500 and never leaks internal details', async () => {
  const res = await app.inject({
    method: 'GET',
    url: '/api/v2/problem-test/plain-error',
    headers: { 'accept-language': 'en' },
  });

  expect(res.statusCode).toBe(500);
  expect(res.headers['content-type']).toContain('application/problem+json');
  expect(res.json()).toMatchObject({
    type: 'urn:braidsbook:problem:common.internal',
    title: 'Internal error',
    status: 500,
    detail: 'An unexpected error occurred.',
    code: 'common.internal',
  });
  expect(res.body).not.toContain('secret internal detail');
  expect(res.body).not.toContain('Error:');
});
