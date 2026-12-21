import { readFileSync } from 'node:fs';
import { Inject, Injectable } from '@nestjs/common';
import { type App, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { AppError } from '../common/errors/app-error.js';
import type { Env } from '../config/env.js';
import { ENV } from '../db/db.module.js';

export type VerifiedSocialToken = {
  provider: 'google' | 'apple' | 'facebook';
  providerUserId: string;
  email: string | undefined;
  emailVerified: boolean;
};

export abstract class SocialTokenVerifier {
  abstract verify(idToken: string): Promise<VerifiedSocialToken>;
}

const PROVIDERS = {
  'google.com': 'google',
  'apple.com': 'apple',
  'facebook.com': 'facebook',
} as const;

// Checks a Firebase ID token (the app signs in with Google or Apple through Firebase).
@Injectable()
export class FirebaseTokenVerifier extends SocialTokenVerifier {
  private app: App | undefined;

  constructor(@Inject(ENV) private readonly env: Env) {
    super();
  }

  async verify(idToken: string): Promise<VerifiedSocialToken> {
    const decoded = await getAuth(this.firebase())
      .verifyIdToken(idToken)
      .catch(() => {
        throw new AppError('auth.invalid_social_token');
      });
    const signInProvider = decoded.firebase.sign_in_provider;
    const provider = PROVIDERS[signInProvider as keyof typeof PROVIDERS];
    if (!provider) throw new AppError('auth.social_provider_unsupported');
    const identities = decoded.firebase.identities as Record<string, string[] | undefined>;
    return {
      provider,
      providerUserId: identities[signInProvider]?.[0] ?? decoded.uid,
      email: decoded.email,
      emailVerified: decoded.email_verified === true,
    };
  }

  private firebase(): App {
    if (this.app) return this.app;
    const path = this.env.FIREBASE_SERVICE_ACCOUNT_PATH;
    if (!path) throw new Error('FIREBASE_SERVICE_ACCOUNT_PATH is not set');
    this.app =
      getApps()[0] ?? initializeApp({ credential: cert(JSON.parse(readFileSync(path, 'utf8'))) });
    return this.app;
  }
}
