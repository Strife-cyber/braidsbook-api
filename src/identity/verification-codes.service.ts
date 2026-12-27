import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, sql } from 'drizzle-orm';
import { Clock } from '../common/clock/clock.js';
import type { Env } from '../config/env.js';
import { DB, type Db, ENV } from '../db/db.module.js';
import { verificationCodes } from '../db/schema/index.js';

export type CodePurpose = 'email_confirmation' | 'password_reset';

export const CODE_MINUTES: Record<CodePurpose, number> = {
  email_confirmation: 30,
  password_reset: 15,
};
export const MAX_WRONG_ATTEMPTS = 5;

// One live 6-digit code per user and purpose; only a keyed hash is stored.
@Injectable()
export class VerificationCodesService {
  private readonly key: string;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) env: Env,
    private readonly clock: Clock,
  ) {
    this.key = env.JWT_SECRET;
  }

  private hash(userId: string, purpose: CodePurpose, code: string): string {
    return createHmac('sha256', this.key).update(`${userId}:${purpose}:${code}`).digest('hex');
  }

  // Replaces any earlier code, so only the latest email works.
  async issue(userId: string, purpose: CodePurpose): Promise<string> {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const values = {
      secretHash: this.hash(userId, purpose, code),
      wrongAttempts: 0,
      expiresAt: new Date(this.clock.now().getTime() + CODE_MINUTES[purpose] * 60_000),
    };
    await this.db
      .insert(verificationCodes)
      .values({ userId, purpose, ...values })
      .onConflictDoUpdate({
        target: [verificationCodes.userId, verificationCodes.purpose],
        set: values,
      });
    return code;
  }

  // Counts the attempt first (atomically), so parallel guesses cannot exceed the limit. Whoever
  // deletes the row used the code: the same code sent twice at once works once.
  async consume(userId: string, purpose: CodePurpose, code: string): Promise<boolean> {
    const live = and(
      eq(verificationCodes.userId, userId),
      eq(verificationCodes.purpose, purpose),
      gt(verificationCodes.expiresAt, this.clock.now()),
    );
    const [row] = await this.db
      .update(verificationCodes)
      .set({ wrongAttempts: sql`${verificationCodes.wrongAttempts} + 1` })
      .where(live)
      .returning({
        secretHash: verificationCodes.secretHash,
        attempts: verificationCodes.wrongAttempts,
      });
    if (!row || row.attempts > MAX_WRONG_ATTEMPTS) return false;

    const expected = Buffer.from(row.secretHash);
    const given = Buffer.from(this.hash(userId, purpose, code));
    const matches = expected.length === given.length && timingSafeEqual(expected, given);
    if (!matches && row.attempts < MAX_WRONG_ATTEMPTS) return false;
    const used = await this.db
      .delete(verificationCodes)
      .where(
        and(
          eq(verificationCodes.userId, userId),
          eq(verificationCodes.purpose, purpose),
          // Not a newer code sent meanwhile.
          eq(verificationCodes.secretHash, row.secretHash),
        ),
      )
      .returning({ userId: verificationCodes.userId });
    return matches && used.length > 0;
  }
}
