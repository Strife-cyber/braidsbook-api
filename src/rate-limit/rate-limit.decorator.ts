import { SetMetadata } from '@nestjs/common';
import type { RateLimitPolicy } from './rate-limit.policies.js';

export const RATE_LIMIT_POLICY = 'rate-limit:policy';

// Routes use the "default" policy unless they pick a stricter one.
export const RateLimit = (policy: RateLimitPolicy) => SetMetadata(RATE_LIMIT_POLICY, policy);

// For monitors, which ask often and from one address.
export const NoRateLimit = () => SetMetadata(RATE_LIMIT_POLICY, null);
