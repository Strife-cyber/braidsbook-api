import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ZodValidationException } from 'nestjs-zod';
import type { $ZodIssue } from 'zod/v4/core';
import type { Language } from '../i18n/language.js';
import { languageOfRequest } from '../i18n/request-language.js';
import { translate } from '../i18n/translate.js';
import { AppError } from './app-error.js';
import { ERROR_CODES, type ErrorCode } from './error-codes.js';

export type FieldProblem = { field: string; code: string; message: string };

type ProblemDescription = {
  code: ErrorCode;
  params: Record<string, string | number>;
  errors?: FieldProblem[];
};

type ProblemBody = {
  type: string;
  title: string;
  status: number;
  detail: string;
  code: ErrorCode;
  instance: string;
  requestId: string;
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
    case 429:
      return 'common.too_many_requests';
    default:
      return 'common.internal';
  }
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
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    const language = languageOfRequest(request);
    const problem = describeError(exception, language);
    const status = ERROR_CODES[problem.code].status;

    const body: ProblemBody = {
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
