import { z } from 'zod';

export const RATE_LIMIT_POLICIES = [
  'default',
  'login',
  'register',
  'password_reset',
  'verification_code',
  'upload',
  'call',
  'livekit_webhook',
  'contact',
  'team_invitation',
] as const;
export type RateLimitPolicy = (typeof RATE_LIMIT_POLICIES)[number];

export const limitSchema = z.object({
  limit: z.number().int().positive(),
  windowSeconds: z.number().int().positive(),
});
export type Limit = z.infer<typeof limitSchema>;

// Used only while the settings table has no row for the policy.
export const FALLBACK_LIMITS: Record<RateLimitPolicy, Limit> = {
  default: { limit: 120, windowSeconds: 60 },
  login: { limit: 5, windowSeconds: 60 },
  register: { limit: 5, windowSeconds: 600 },
  password_reset: { limit: 3, windowSeconds: 900 },
  verification_code: { limit: 5, windowSeconds: 900 },
  upload: { limit: 60, windowSeconds: 600 },
  call: { limit: 10, windowSeconds: 60 },
  livekit_webhook: { limit: 6000, windowSeconds: 60 },
  contact: { limit: 5, windowSeconds: 3600 },
  team_invitation: { limit: 30, windowSeconds: 3600 },
};

export const settingKey = (policy: RateLimitPolicy) => `rate_limit.${policy}`;
