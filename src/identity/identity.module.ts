import { Module } from '@nestjs/common';
import { FirebaseTokenVerifier, SocialTokenVerifier } from '../firebase/social-token-verifier.js';
import { PlaceService } from '../geography/place.service.js';
import { RateLimitModule } from '../rate-limit/rate-limit.module.js';
import { LoginController } from './login.controller.js';
import { LoginService } from './login.service.js';
import { RefreshService } from './refresh.service.js';
import { RegistrationController } from './registration.controller.js';
import { RegistrationService } from './registration.service.js';
import { SocialAuthController } from './social-auth.controller.js';
import { SocialAuthService } from './social-auth.service.js';

@Module({
  imports: [RateLimitModule],
  controllers: [RegistrationController, LoginController, SocialAuthController],
  providers: [
    RegistrationService,
    LoginService,
    RefreshService,
    SocialAuthService,
    PlaceService,
    { provide: SocialTokenVerifier, useClass: FirebaseTokenVerifier },
  ],
})
export class IdentityModule {}
