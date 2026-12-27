import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyReply } from 'fastify';
import { type AuthenticatedRequest, REQUEST_USER } from '../auth/auth.decorators.js';
import { AppError } from '../common/errors/app-error.js';
import { LimitSettingsService } from './limit-settings.service.js';
import { RATE_LIMIT_POLICY } from './rate-limit.decorator.js';
import type { RateLimitPolicy } from './rate-limit.policies.js';
import { RateLimitStore } from './rate-limit.store.js';

// Runs after the auth guard so a signed-in user is also counted on their own.
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly settings: LimitSettingsService,
    private readonly store: RateLimitStore,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const chosen = this.reflector.getAllAndOverride<RateLimitPolicy | null | undefined>(
      RATE_LIMIT_POLICY,
      targets,
    );
    if (chosen === null) return true;
    const policy = chosen ?? 'default';
    const { limit, windowSeconds } = await this.settings.get(policy);

    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const keys = [`${policy}:ip:${request.ip}`];
    const user = request[REQUEST_USER];
    if (user) keys.push(`${policy}:user:${user.userId}`);

    const waits = await Promise.all(keys.map((key) => this.store.hit(key, limit, windowSeconds)));
    const retryAfter = Math.max(...waits);
    if (retryAfter > 0) {
      http.getResponse<FastifyReply>().header('retry-after', String(retryAfter));
      throw new AppError('common.too_many_requests');
    }
    return true;
  }
}
