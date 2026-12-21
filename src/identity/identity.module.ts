import { Module } from '@nestjs/common';
import { PlaceService } from '../geography/place.service.js';
import { RateLimitModule } from '../rate-limit/rate-limit.module.js';
import { LoginController } from './login.controller.js';
import { LoginService } from './login.service.js';
import { RefreshService } from './refresh.service.js';
import { RegistrationController } from './registration.controller.js';
import { RegistrationService } from './registration.service.js';

@Module({
  imports: [RateLimitModule],
  controllers: [RegistrationController, LoginController],
  providers: [RegistrationService, LoginService, RefreshService, PlaceService],
})
export class IdentityModule {}
