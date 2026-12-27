import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { Clock } from '../common/clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import { loginSessions } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';

export const REFRESH_TOKEN_DAYS = 30;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// A refresh token is an opaque random string; only its hash is stored, one row per session.
@Injectable()
export class RefreshTokenService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  private newToken(): string {
    return randomBytes(32).toString('base64url');
  }

  private expiry(): Date {
    return new Date(this.clock.now().getTime() + REFRESH_TOKEN_DAYS * 86_400_000);
  }

  async issue(userId: string): Promise<string> {
    const token = this.newToken();
    await this.db
      .insert(loginSessions)
      .values({ id: uuidv7(), userId, tokenHash: hashToken(token), expiresAt: this.expiry() });
    return token;
  }

  // Swaps the token for a new one in the same row; returns undefined if unknown or expired.
  async rotate(token: string): Promise<{ userId: string; token: string } | undefined> {
    const next = this.newToken();
    const [row] = await this.db
      .update(loginSessions)
      .set({ tokenHash: hashToken(next), expiresAt: this.expiry() })
      .where(
        and(
          eq(loginSessions.tokenHash, hashToken(token)),
          gt(loginSessions.expiresAt, this.clock.now()),
        ),
      )
      .returning({ userId: loginSessions.userId });
    return row ? { userId: row.userId, token: next } : undefined;
  }

  // With userId, only that user's session can be ended by this token.
  async revoke(token: string, userId?: string): Promise<void> {
    const sameToken = eq(loginSessions.tokenHash, hashToken(token));
    await this.db
      .delete(loginSessions)
      .where(userId ? and(sameToken, eq(loginSessions.userId, userId)) : sameToken);
  }

  async revokeAll(userId: string, db: Db | Tx = this.db): Promise<void> {
    await db.delete(loginSessions).where(eq(loginSessions.userId, userId));
  }
}
