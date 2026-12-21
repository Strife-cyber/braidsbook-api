import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ZodValidationException } from 'nestjs-zod';
import { AppError, type FieldError } from './app-error.js';
import { ERROR_STATUS, type ErrorCode } from './error-codes.js';
import { ERROR_MESSAGES, pickLanguage } from './messages.js';

type Problem = { code: ErrorCode; fields: FieldError[] };

function toProblem(error: unknown): Problem {
  if (error instanceof AppError) return { code: error.code, fields: error.fields };
  if (error instanceof ZodValidationException) {
    const issues = (
      error.getZodError() as { issues: { path: PropertyKey[]; code: string; message: string }[] }
    ).issues;
    const fields = issues.map((issue) => ({
      field: issue.path.map(String).join('.'),
      code: issue.code,
      message: issue.message,
    }));
    return { code: 'validation.failed', fields };
  }
  if (error instanceof HttpException) {
    const status = error.getStatus();
    const code = (Object.keys(ERROR_STATUS) as ErrorCode[]).find((c) => ERROR_STATUS[c] === status);
    return { code: code ?? 'common.internal', fields: [] };
  }
  return { code: 'common.internal', fields: [] };
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemFilter.name);

  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    const { code, fields } = toProblem(error);
    const status = ERROR_STATUS[code];
    if (status >= 500) this.logger.error(error);

    const message = ERROR_MESSAGES[pickLanguage(req.headers['accept-language'])][code];
    void reply
      .status(status)
      .header('content-type', 'application/problem+json')
      .send({
        type: `urn:braidsbook:error:${code}`,
        title: message,
        status,
        code,
        instance: req.url,
        ...(fields.length > 0 ? { errors: fields } : {}),
      });
  }
}
