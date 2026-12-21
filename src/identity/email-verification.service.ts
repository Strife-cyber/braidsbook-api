import { Inject, Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { users } from '../db/schema/index.js';
import { Mailer } from '../mail/mailer.js';
import { passwordResetEmail, verificationEmail } from '../mail/templates.js';
import { findAuthUser } from './auth-user.js';
import { CODE_MINUTES, VerificationCodesService } from './verification-codes.service.js';

@Injectable()
export class EmailVerificationService {
  private readonly logger = new Logger(EmailVerificationService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly codes: VerificationCodesService,
    private readonly mailer: Mailer,
  ) {}

  async status(userId: string): Promise<{ emailVerified: boolean }> {
    const found = await findAuthUser(this.db, eq(users.id, userId));
    if (!found) throw new AppError('auth.unauthenticated');
    return { emailVerified: found.user.emailVerified };
  }

  async request(userId: string): Promise<void> {
    const found = await findAuthUser(this.db, eq(users.id, userId));
    if (!found) throw new AppError('auth.unauthenticated');
    if (found.user.emailVerified) throw new AppError('auth.email_already_verified');
    await this.sendCode(userId);
  }

  async verify(userId: string, code: string): Promise<void> {
    if (!(await this.codes.consume(userId, 'email_confirmation', code))) {
      throw new AppError('auth.verification_code_invalid');
    }
    await this.db.update(users).set({ emailVerified: true }).where(eq(users.id, userId));
  }

  // Sends the confirmation code; a mail failure never fails the caller.
  async sendCode(userId: string): Promise<void> {
    await this.sendCodeMail(userId, 'email_confirmation');
  }

  async sendPasswordResetCode(userId: string): Promise<void> {
    await this.sendCodeMail(userId, 'password_reset');
  }

  private async sendCodeMail(userId: string, purpose: 'email_confirmation' | 'password_reset') {
    const found = await findAuthUser(this.db, eq(users.id, userId));
    if (!found) return;
    const code = await this.codes.issue(userId, purpose);
    const build = purpose === 'email_confirmation' ? verificationEmail : passwordResetEmail;
    const content = build(found.profile.language, {
      firstName: found.profile.firstName,
      code,
      minutes: CODE_MINUTES[purpose],
    });
    try {
      await this.mailer.send({ to: found.user.email, ...content });
    } catch (error) {
      this.logger.error(`Could not send ${purpose} mail to user ${userId}`, error);
    }
  }
}
