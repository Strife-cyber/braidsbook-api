import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppError } from '../common/errors/app-error.js';
import { REQUEST_PROFILE_LANGUAGE } from '../common/i18n/request-language.js';
import { AccessTokenService } from './access-token.service.js';
import { type AuthenticatedRequest, IS_PUBLIC, REQUEST_USER, ROLES } from './auth.decorators.js';
import type { RoleName } from './roles.js';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: AccessTokenService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    const user = token ? await this.tokens.verify(token) : undefined;
    if (!user) throw new AppError('auth.unauthenticated');

    request[REQUEST_USER] = user;
    (request as unknown as Record<symbol, unknown>)[REQUEST_PROFILE_LANGUAGE] = user.language;

    const roles = this.reflector.getAllAndOverride<RoleName[] | undefined>(ROLES, targets);
    const holds = (role: RoleName) => role === user.role || role === user.adminLevel;
    if (roles && !roles.some(holds)) throw new AppError('auth.forbidden');
    return true;
  }
}
