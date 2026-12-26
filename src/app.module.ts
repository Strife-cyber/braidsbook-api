import { Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ZodSerializerInterceptor, ZodValidationPipe } from 'nestjs-zod';
import { AdminModule } from './admin/admin.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AvailabilityModule } from './availability/availability.module.js';
import { BookingModule } from './booking/booking.module.js';
import { CatalogueModule } from './catalogue/catalogue.module.js';
import { CommonModule } from './common/common.module.js';
import { ProblemFilter } from './common/errors/problem.filter.js';
import { DbModule } from './db/db.module.js';
import { FilesModule } from './files/files.module.js';
import { FirebaseModule } from './firebase/firebase.module.js';
import { GeographyModule } from './geography/geography.module.js';
import { HealthController } from './health/health.controller.js';
import { IdentityModule } from './identity/identity.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { MailModule } from './mail/mail.module.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { ProfessionalsModule } from './professionals/professionals.module.js';
import { RateLimitModule } from './rate-limit/rate-limit.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { RecommendationsModule } from './recommendations/recommendations.module.js';
import { RedisModule } from './redis/redis.module.js';
import { ReviewsModule } from './reviews/reviews.module.js';
import { SalonTeamModule } from './salon-team/salon-team.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { ShopModule } from './shop/shop.module.js';
import { PlansModule } from './subscriptions/plans.module.js';
import { WebsiteModule } from './website/website.module.js';

@Module({
  imports: [
    CommonModule,
    MailModule,
    FirebaseModule,
    DbModule,
    RedisModule,
    SettingsModule,
    JobsModule,
    AuthModule,
    RateLimitModule,
    RealtimeModule,
    FilesModule,
    IdentityModule,
    GeographyModule,
    CatalogueModule,
    ProfessionalsModule,
    AvailabilityModule,
    BookingModule,
    MessagingModule,
    NotificationsModule,
    RecommendationsModule,
    ReviewsModule,
    SalonTeamModule,
    PlansModule,
    ShopModule,
    WebsiteModule,
    AdminModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_FILTER, useClass: ProblemFilter },
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor },
  ],
})
export class AppModule {}
