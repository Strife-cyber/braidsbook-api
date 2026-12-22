import { Inject, Injectable } from '@nestjs/common';
import { decodeJwt, jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';
import { Clock } from '../common/clock/clock.js';
import { type Env } from '../config/env.js';
import { ENV } from '../db/db.module.js';
import { ROLE_NAMES, type RoleName } from './roles.js';

export const ACCESS_TOKEN_SECONDS = 15 * 60;

const claimsSchema = z.object({
  sub: z.uuid(),
  role: z.enum(ROLE_NAMES),
  lang: z.enum(['fr', 'en']),
});

export type AccessClaims = { userId: string; role: RoleName; language: 'fr' | 'en' };

@Injectable()
export class AccessTokenService {
  private readonly key: Uint8Array;

  constructor(
    @Inject(ENV) env: Env,
    private readonly clock: Clock,
  ) {
    this.key = new TextEncoder().encode(env.JWT_SECRET);
  }

  async sign(claims: AccessClaims): Promise<string> {
    const issuedAt = Math.floor(this.clock.now().getTime() / 1000);
    return new SignJWT({ role: claims.role, lang: claims.language })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(claims.userId)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + ACCESS_TOKEN_SECONDS)
      .sign(this.key);
  }

  // Only for a token that was verified before.
  expiryOf(token: string): Date {
    return new Date((decodeJwt(token).exp ?? 0) * 1000);
  }

  // Returns undefined for any invalid, tampered or expired token.
  async verify(token: string): Promise<AccessClaims | undefined> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: ['HS256'],
        currentDate: this.clock.now(),
      });
      const claims = claimsSchema.parse(payload);
      return { userId: claims.sub, role: claims.role, language: claims.lang };
    } catch {
      return undefined;
    }
  }
}
