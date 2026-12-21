import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { PasswordService } from '../auth/password.service.js';
import { ROLE_NAMES } from '../auth/roles.js';
import { SessionService } from '../auth/session.service.js';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { roles, userProfiles, users } from '../db/schema/index.js';
import { LimitSettingsService } from '../rate-limit/limit-settings.service.js';
import { RateLimitStore } from '../rate-limit/rate-limit.store.js';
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
    const [row] = await this.db
      .select({
        user: users,
        profile: userProfiles,
        role: roles.name,
      })
      .from(users)
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .innerJoin(roles, eq(roles.id, users.roleId))
      .where(eq(users.email, input.email));

    const valid = await this.passwords.verify(
      row?.user.passwordHash ?? this.dummyHash,
      input.password,
    );
    if (!row?.user.passwordHash || !valid) throw new AppError('auth.invalid_credentials');

    const { user, profile } = row;
    if (user.status === 'blocked') throw new AppError('auth.account_blocked');
    if (
      user.status === 'suspended' &&
      (!user.suspendedUntil || user.suspendedUntil > this.clock.now())
    ) {
      throw new AppError('auth.account_suspended');
    }

    const role = ROLE_NAMES.find((name) => name === row.role);
    if (!role) throw new Error(`Unknown role ${row.role}`);
    const session = await this.sessions.start({
      userId: user.id,
      role,
      language: profile.language,
    });
    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: profile.firstName,
        lastName: profile.lastName,
        phone: profile.phone,
        countryCode: profile.countryCode,
        language: profile.language,
        role,
        emailVerified: user.emailVerified,
      },
      ...session,
    };
  }

  // Slows password guessing on one account, whichever IP it comes from.
  private async limitPerEmail(email: string): Promise<void> {
    const { limit, windowSeconds } = await this.limits.get('login');
    if (this.store.hit(`login:email:${email}`, limit, windowSeconds) > 0) {
      throw new AppError('common.too_many_requests');
    }
  }
}
