import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { SessionService } from '../auth/session.service.js';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { loginSessions, socialLogins, users } from '../db/schema/index.js';
import {
  SocialTokenVerifier,
  type VerifiedSocialToken,
} from '../firebase/social-token-verifier.js';
import { assertCanSignIn, findAuthUser, toAuthResponse } from './auth-user.js';
import type { RegistrationResponse } from './registration.contracts.js';
import { RegistrationService, type SocialIdentity } from './registration.service.js';
import type {
  socialRegisterClientSchema,
  socialRegisterHairdresserSchema,
  socialRegisterSalonOwnerSchema,
} from './social.contracts.js';

type VerifiedWithEmail = VerifiedSocialToken & { email: string };

@Injectable()
export class SocialAuthService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly verifier: SocialTokenVerifier,
    private readonly sessions: SessionService,
    private readonly registration: RegistrationService,
    private readonly clock: Clock,
  ) {}

  // Signs in a linked account, or links the provider to the account with the same email.
  async login(idToken: string): Promise<RegistrationResponse> {
    const token = await this.verifyWithEmail(idToken);
    const [link] = await this.db
      .select({ userId: socialLogins.userId })
      .from(socialLogins)
      .where(
        and(
          eq(socialLogins.provider, token.provider),
          eq(socialLogins.providerUserId, token.providerUserId),
        ),
      );

    let found = link ? await findAuthUser(this.db, eq(users.id, link.userId)) : undefined;
    if (!found) {
      found = await findAuthUser(this.db, eq(users.email, token.email));
      if (!found) throw new AppError('auth.social_signup_required');
      // Before the link: a refused sign-in must leave the account as it was.
      assertCanSignIn(found, this.clock.now());
      const taken = await this.link(found.user, token);
      // Unverified at the lookup and verified now: by this link, or by a reset that came first.
      if (!found.user.emailVerified) {
        const passwordHash = taken ? null : found.user.passwordHash;
        found = { ...found, user: { ...found.user, emailVerified: true, passwordHash } };
      }
    }

    assertCanSignIn(found, this.clock.now());
    const session = await this.sessions.start({
      userId: found.user.id,
      role: found.role,
      adminLevel: found.adminLevel,
      language: found.profile.language,
    });
    return toAuthResponse(found, session);
  }

  // Nobody proved the email of an unverified account: whoever chose its password may not own the
  // address. The provider just proved it, so that password and its sessions stop working. Only if
  // the row is still unverified: a reset finished in the meantime proved the address and keeps its
  // new password. True when the account was taken back.
  private async link(user: { id: string; emailVerified: boolean }, token: VerifiedWithEmail) {
    return this.db.transaction(async (tx) => {
      const taken = user.emailVerified
        ? []
        : await tx
            .update(users)
            .set({ emailVerified: true, passwordHash: null })
            .where(and(eq(users.id, user.id), eq(users.emailVerified, false)))
            .returning({ id: users.id });
      if (taken.length > 0) {
        await tx.delete(loginSessions).where(eq(loginSessions.userId, user.id));
      }
      await tx
        .insert(socialLogins)
        .values({
          provider: token.provider,
          providerUserId: token.providerUserId,
          userId: user.id,
        })
        .onConflictDoNothing();
      return taken.length > 0;
    });
  }

  async registerClient(body: z.infer<typeof socialRegisterClientSchema>) {
    const { idToken, ...input } = body;
    const { token, social } = await this.identify(idToken);
    return this.registration.registerClient({ ...input, email: token.email }, social);
  }

  async registerHairdresser(body: z.infer<typeof socialRegisterHairdresserSchema>) {
    const { idToken, ...input } = body;
    const { token, social } = await this.identify(idToken);
    return this.registration.registerHairdresser({ ...input, email: token.email }, social);
  }

  async registerSalonOwner(body: z.infer<typeof socialRegisterSalonOwnerSchema>) {
    const { idToken, ...input } = body;
    const { token, social } = await this.identify(idToken);
    return this.registration.registerSalonOwner({ ...input, email: token.email }, social);
  }

  private async identify(
    idToken: string,
  ): Promise<{ token: VerifiedWithEmail; social: SocialIdentity }> {
    const token = await this.verifyWithEmail(idToken);
    return { token, social: { provider: token.provider, providerUserId: token.providerUserId } };
  }

  private async verifyWithEmail(idToken: string): Promise<VerifiedWithEmail> {
    const token = await this.verifier.verify(idToken);
    if (!token.email || !token.emailVerified) throw new AppError('auth.social_email_unverified');
    return { ...token, email: token.email.trim().toLowerCase() };
  }
}
