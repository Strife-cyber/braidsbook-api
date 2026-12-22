import { Injectable } from '@nestjs/common';
import {
  ACCESS_TOKEN_SECONDS,
  type AccessClaims,
  AccessTokenService,
} from './access-token.service.js';
import { RefreshTokenService } from './refresh-token.service.js';

export type Session = { accessToken: string; refreshToken: string; expiresIn: number };

@Injectable()
export class SessionService {
  constructor(
    private readonly access: AccessTokenService,
    private readonly refresh: RefreshTokenService,
  ) {}

  async start(user: AccessClaims): Promise<Session> {
    return {
      accessToken: await this.access.sign(user),
      refreshToken: await this.refresh.issue(user.userId),
      expiresIn: ACCESS_TOKEN_SECONDS,
    };
  }
}
