import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { AccessClaims } from './access-token.service.js';
import type { RoleName } from './roles.js';

export const IS_PUBLIC = 'auth:public';
export const ROLES = 'auth:roles';
export const REQUEST_USER = Symbol('REQUEST_USER');

export type CurrentUserData = AccessClaims;
export type AuthenticatedRequest = FastifyRequest & { [REQUEST_USER]?: CurrentUserData };

// Every route needs a signed-in user unless it says otherwise.
// Public(false) on a method undoes a class-level @Public().
export const Public = (enabled = true) => SetMetadata(IS_PUBLIC, enabled);
export const Roles = (...roles: RoleName[]) => SetMetadata(ROLES, roles);

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const user = ctx.switchToHttp().getRequest<AuthenticatedRequest>()[REQUEST_USER];
  if (!user) throw new Error('CurrentUser used on a route without authentication');
  return user;
});
