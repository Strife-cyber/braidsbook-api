import { Module } from '@nestjs/common';
import { AvailabilityModule } from '../availability/availability.module.js';
import { FilesModule } from '../files/files.module.js';
import { FirebaseTokenVerifier, SocialTokenVerifier } from '../firebase/social-token-verifier.js';
import { GeographyModule } from '../geography/geography.module.js';
import { MarketingModule } from '../marketing/marketing.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ProfessionalsModule } from '../professionals/professionals.module.js';
import { RateLimitModule } from '../rate-limit/rate-limit.module.js';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module.js';
import { AccountCodesController } from './account-codes.controller.js';
import { AccountDeletionController } from './account-deletion.controller.js';
import { AccountDeletionService } from './account-deletion.service.js';
import { EmailVerificationService } from './email-verification.service.js';
import { LoginController } from './login.controller.js';
import { LoginService } from './login.service.js';
import { PasswordResetService } from './password-reset.service.js';
import { ProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';
import { RefreshService } from './refresh.service.js';
import { RegistrationController } from './registration.controller.js';
import { RegistrationService } from './registration.service.js';
import { SessionCleanup } from './session-cleanup.service.js';
import { SocialAuthController } from './social-auth.controller.js';
import { SocialAuthService } from './social-auth.service.js';
import { VerificationCodesService } from './verification-codes.service.js';

@Module({
  imports: [
    FilesModule,
    RateLimitModule,
    GeographyModule,
    MarketingModule,
    NotificationsModule,
    SubscriptionsModule,
    // Last: the order of the modules is the order of the docs.
    ProfessionalsModule,
    AvailabilityModule,
  ],
  controllers: [
    RegistrationController,
    LoginController,
    SocialAuthController,
    AccountCodesController,
    AccountDeletionController,
    ProfileController,
  ],
  providers: [
    RegistrationService,
    LoginService,
    RefreshService,
    SocialAuthService,
    VerificationCodesService,
    EmailVerificationService,
    PasswordResetService,
    AccountDeletionService,
    ProfileService,
    SessionCleanup,
    { provide: SocialTokenVerifier, useClass: FirebaseTokenVerifier },
  ],
  exports: [AccountDeletionService, EmailVerificationService, RegistrationService],
})
export class IdentityModule {}
