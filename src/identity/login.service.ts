import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { PasswordService } from '../auth/password.service.js';
import { SessionService } from '../auth/session.service.js';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { users } from '../db/schema/index.js';
import { LimitSettingsService } from '../rate-limit/limit-settings.service.js';
import { RateLimitStore } from '../rate-limit/rate-limit.store.js';
import { assertCanSignIn, findAuthUser, toAuthResponse } from './auth-user.js';
import type { Login } from './login.contracts.js';
import type { RegistrationResponse } from './registration.contracts.js';

@Injectable()
export class LoginService implements OnModuleInit {
  // Checked against when the email is unknown, so timing does not reveal which emails exist.
  private dummyHash = '';

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly clock: Clock,
    private readonly limits: LimitSettingsService,
    private readonly store: RateLimitStore,
  ) {}

  async onModuleInit(): Promise<void> {
    this.dummyHash = await this.passwords.hash('dummy-password-for-timing');
  }

  async login(input: Login): Promise<RegistrationResponse> {
    await this.limitPerEmail(input.email);
    const found = await findAuthUser(this.db, eq(users.email, input.email));
    const valid = await this.passwords.verify(
      found?.user.passwordHash ?? this.dummyHash,
      input.password,
    );
    if (!found?.user.passwordHash || !valid) throw new AppError('auth.invalid_credentials');

    assertCanSignIn(found, this.clock.now());
    await this.upgradeHash(found.user.id, found.user.passwordHash, input.password);
    const session = await this.sessions.start({
      userId: found.user.id,
      role: found.role,
      adminLevel: found.adminLevel,
      language: found.profile.language,
    });
    return toAuthResponse(found, session);
  }

  // The old hash is in the condition, so a password changed meanwhile is not overwritten.
  private async upgradeHash(userId: string, hash: string, password: string): Promise<void> {
    if (!this.passwords.isOutdated(hash)) return;
    await this.db
      .update(users)
      .set({ passwordHash: await this.passwords.hash(password) })
      .where(and(eq(users.id, userId), eq(users.passwordHash, hash)));
  }

  // Slows password guessing on one account, whichever IP it comes from.
  private async limitPerEmail(email: string): Promise<void> {
    const { limit, windowSeconds } = await this.limits.get('login');
    if ((await this.store.hit(`login:email:${email}`, limit, windowSeconds)) > 0) {
      throw new AppError('common.too_many_requests');
    }
  }
}
