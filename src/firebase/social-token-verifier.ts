import { Injectable } from '@nestjs/common';
import { getAuth } from 'firebase-admin/auth';
import { AppError } from '../common/errors/app-error.js';
import { FirebaseApp } from './firebase-app.js';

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
  constructor(private readonly firebase: FirebaseApp) {
    super();
  }

  async verify(idToken: string): Promise<VerifiedSocialToken> {
    const decoded = await getAuth(this.firebase.get())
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
}
