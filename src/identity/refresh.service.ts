import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { ACCESS_TOKEN_SECONDS, AccessTokenService } from '../auth/access-token.service.js';
import { RefreshTokenService } from '../auth/refresh-token.service.js';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { users } from '../db/schema/index.js';
import { assertCanSignIn, findAuthUser, toAuthResponse } from './auth-user.js';
import type { RegistrationResponse } from './registration.contracts.js';

@Injectable()
export class RefreshService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessTokenService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly clock: Clock,
  ) {}

  async refresh(refreshToken: string): Promise<RegistrationResponse> {
    const rotated = await this.refreshTokens.rotate(refreshToken);
    if (!rotated) throw new AppError('auth.unauthenticated');

    const found = await findAuthUser(this.db, eq(users.id, rotated.userId));
    if (!found) throw new AppError('auth.unauthenticated');
    try {
      assertCanSignIn(found, this.clock.now());
    } catch (error) {
      await this.refreshTokens.revoke(rotated.token, found.user.id);
      throw error;
    }

    const accessToken = await this.access.sign({
      userId: found.user.id,
      role: found.role,
      adminLevel: found.adminLevel,
      language: found.profile.language,
    });
    return toAuthResponse(found, {
      accessToken,
      refreshToken: rotated.token,
      expiresIn: ACCESS_TOKEN_SECONDS,
    });
  }

  // Idempotent. Only the caller's own session can be ended with their token.
  logout(userId: string, refreshToken: string): Promise<void> {
    return this.refreshTokens.revoke(refreshToken, userId);
  }
}
