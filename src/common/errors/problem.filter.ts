import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ZodValidationException } from 'nestjs-zod';
import type { $ZodIssue } from 'zod/v4/core';
import type { Language } from '../i18n/language.js';
import { languageOfRequest } from '../i18n/request-language.js';
import { translate } from '../i18n/translate.js';
import { AppError } from './app-error.js';
import { ERROR_CODES, type ErrorCode } from './error-codes.js';
import type { FieldProblem, Problem } from './problem.contracts.js';

type ProblemDescription = {
  code: ErrorCode;
  params: Record<string, string | number>;
  errors?: FieldProblem[];
};

function isZodIssue(value: unknown): value is $ZodIssue {
  if (typeof value !== 'object' || value === null) return false;
  const issue = value as { path?: unknown; message?: unknown };
  return Array.isArray(issue.path) && typeof issue.message === 'string';
}

function zodIssues(value: unknown): $ZodIssue[] {
  if (typeof value !== 'object' || value === null || !('issues' in value)) return [];
  const issues = (value as { issues?: unknown }).issues;
  return Array.isArray(issues) ? issues.filter(isZodIssue) : [];
}

function codeForHttpStatus(status: number): ErrorCode {
  switch (status) {
    case 401:
      return 'auth.invalid_credentials';
    case 403:
      return 'auth.forbidden';
    case 404:
      return 'common.not_found';
    case 405:
      return 'common.method_not_allowed';
    case 413:
      return 'common.body_too_large';
    case 415:
      return 'common.unsupported_media_type';
    case 429:
      return 'common.too_many_requests';
    default:
      return status >= 400 && status < 500 ? 'common.bad_request' : 'common.internal';
  }
}

// The values of a failed query may be personal (emails, codes), so only its text is kept.
function traceOf(error: unknown): string {
  if (error instanceof DrizzleQueryError) {
    return `Failed query: ${error.query}\n${traceOf(error.cause)}`;
  }
  return error instanceof Error ? (error.stack ?? error.message) : String(error);
}

function describeError(exception: unknown, language: Language): ProblemDescription {
  if (exception instanceof AppError) {
    return { code: exception.code, params: exception.params };
  }
  if (exception instanceof ZodValidationException) {
    const errors = zodIssues(exception.getZodError()).map((issue) => {
      const path = issue.path.map((part) => String(part)).join('.');
      const field = path.length > 0 ? path : 'body';
      return {
        field,
        code: issue.code,
        message: translate(language, 'validation.field_invalid', { field }),
      };
    });
    return { code: 'common.validation_failed', params: {}, errors };
  }
  if (exception instanceof HttpException) {
    return { code: codeForHttpStatus(exception.getStatus()), params: {} };
  }
  return { code: 'common.internal', params: {} };
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    const language = languageOfRequest(request);
    const problem = describeError(exception, language);
    const status = ERROR_CODES[problem.code].status;
    if (problem.code === 'common.internal') {
      // The route, not the address: that one may hold a code or an email.
      const route = `${request.method} ${request.routeOptions.url ?? 'unknown route'}`;
      this.logger.error(`${route} failed (request ${request.id})`, traceOf(exception));
    }

    const body: Problem = {
      type: `urn:braidsbook:problem:${problem.code}`,
      title: translate(language, `problem.${problem.code}.title`),
      status,
      detail: translate(language, `problem.${problem.code}.detail`, problem.params),
      code: problem.code,
      instance: request.url,
      requestId: request.id,
    };
    if (problem.errors !== undefined) body.errors = problem.errors;

    reply.status(status);
    reply.type('application/problem+json');
    reply.send(body);
  }
}
