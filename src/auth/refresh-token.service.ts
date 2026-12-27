import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, gt, lt } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { z } from 'zod';
import { Clock } from '../common/clock/clock.js';
import { DB, type Db } from '../db/db.module.js';
import { loginSessions } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';

export const REFRESH_TOKEN_DAYS = 30;
const LIFETIME_MS = REFRESH_TOKEN_DAYS * 86_400_000;
// An app that sends its token twice at once, or again when the answer got lost, is no thief.
const REPEAT_MS = 10_000;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// The session of a token, which stays when the token is swapped. Tokens given before have none.
function sessionOf(token: string): string | undefined {
  return z.uuid().safeParse(token.split('.')[0]).data;
}

// A refresh token names its session, then holds a random secret; only the hash of the whole is
// stored, one row per session.
@Injectable()
export class RefreshTokenService {
  private readonly logger = new Logger(RefreshTokenService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  private newToken(sessionId: string): string {
    return `${sessionId}.${randomBytes(32).toString('base64url')}`;
  }

  private expiry(): Date {
    return new Date(this.clock.now().getTime() + LIFETIME_MS);
  }

  async issue(userId: string): Promise<string> {
    const id = uuidv7();
    const token = this.newToken(id);
    await this.db
      .insert(loginSessions)
      .values({ id, userId, tokenHash: hashToken(token), expiresAt: this.expiry() });
    return token;
  }

  // Swaps the token for a new one in the same row; returns undefined if unknown or expired.
  async rotate(token: string): Promise<{ userId: string; token: string } | undefined> {
    const [session] = await this.db
      .select({ id: loginSessions.id })
      .from(loginSessions)
      .where(eq(loginSessions.tokenHash, hashToken(token)));
    if (!session) {
      await this.endIfReused(token);
      return undefined;
    }
    const next = this.newToken(session.id);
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

  // A token that was already swapped is held by two people, and nobody can tell who is the thief:
  // both have to sign in again. A session was last swapped when its 30 days started.
  private async endIfReused(token: string): Promise<void> {
    const sessionId = sessionOf(token);
    if (!sessionId) return;
    const swappedBefore = new Date(this.expiry().getTime() - REPEAT_MS);
    const [ended] = await this.db
      .delete(loginSessions)
      .where(and(eq(loginSessions.id, sessionId), lt(loginSessions.expiresAt, swappedBefore)))
      .returning({ userId: loginSessions.userId });
    if (ended) this.logger.warn(`Old refresh token used again, session of ${ended.userId} ended`);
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
