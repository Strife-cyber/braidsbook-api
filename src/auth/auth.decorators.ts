import {
  applyDecorators,
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import { ApiExtension } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import type { AccessClaims } from './access-token.service.js';
import type { RoleName } from './roles.js';

export const IS_PUBLIC = 'auth:public';
// Read and removed when the docs are built.
export const PUBLIC_EXTENSION = 'x-public';
export const ROLES = 'auth:roles';
export const REQUEST_USER = Symbol('REQUEST_USER');

export type CurrentUserData = AccessClaims;
export type AuthenticatedRequest = FastifyRequest & { [REQUEST_USER]?: CurrentUserData };

// Every route needs a signed-in user unless it says otherwise.
// Public(false) on a method undoes a class-level @Public().
export const Public = (enabled = true) =>
  applyDecorators(SetMetadata(IS_PUBLIC, enabled), ApiExtension(PUBLIC_EXTENSION, enabled));
export const Roles = (...roles: RoleName[]) => SetMetadata(ROLES, roles);

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const user = ctx.switchToHttp().getRequest<AuthenticatedRequest>()[REQUEST_USER];
  if (!user) throw new Error('CurrentUser used on a route without authentication');
  return user;
});
