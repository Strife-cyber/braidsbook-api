import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { PasswordService } from '../auth/password.service.js';
import { RefreshTokenService } from '../auth/refresh-token.service.js';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { users } from '../db/schema/index.js';
import { assertCanSignIn, canSignIn, findAuthUser } from './auth-user.js';
import { EmailVerificationService } from './email-verification.service.js';
import { VerificationCodesService } from './verification-codes.service.js';

@Injectable()
export class PasswordResetService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly codes: VerificationCodesService,
    private readonly mails: EmailVerificationService,
    private readonly passwords: PasswordService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly clock: Clock,
  ) {}

  // Answers the same whether or not the email has an account that may sign in.
  async request(email: string): Promise<void> {
    const found = await findAuthUser(this.db, eq(users.email, email));
    if (found && canSignIn(found, this.clock.now()))
      await this.mails.sendPasswordResetCode(found.user.id);
  }

  async confirm(email: string, code: string, newPassword: string): Promise<void> {
    const found = await findAuthUser(this.db, eq(users.email, email));
    if (!found || !(await this.codes.consume(found.user.id, 'password_reset', code))) {
      throw new AppError('auth.verification_code_invalid');
    }
    assertCanSignIn(found, this.clock.now());
    const passwordHash = await this.passwords.hash(newPassword);
    await this.db.transaction(async (tx) => {
      // The code came by mail, so the address is theirs.
      await tx
        .update(users)
        .set({ passwordHash, emailVerified: true })
        .where(eq(users.id, found.user.id));
      // A reset ends every session, so a stolen refresh token stops working too.
      await this.refreshTokens.revokeAll(found.user.id, tx);
    });
  }
}
