import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { LimitSettingsService } from './limit-settings.service.js';
import { RateLimitGuard } from './rate-limit.guard.js';
import { RateLimitStore } from './rate-limit.store.js';

@Module({
  providers: [
    LimitSettingsService,
    RateLimitStore,
    { provide: APP_GUARD, useClass: RateLimitGuard },
  ],
  exports: [LimitSettingsService, RateLimitStore],
})
export class RateLimitModule {}
