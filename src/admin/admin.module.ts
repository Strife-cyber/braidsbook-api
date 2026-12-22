import { Module } from '@nestjs/common';
import { BookingModule } from '../booking/booking.module.js';
import { CatalogueModule } from '../catalogue/catalogue.module.js';
import { FilesModule } from '../files/files.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ShopModule } from '../shop/shop.module.js';
import { AdminAnnouncementService } from './admin-announcement.service.js';
import { AdminBookingController } from './admin-booking.controller.js';
import { AdminCategoryService } from './admin-category.service.js';
import { AdminContentController } from './admin-content.controller.js';
import { AdminHairstyleController } from './admin-hairstyle.controller.js';
import { AdminHairstyleService } from './admin-hairstyle.service.js';
import { AdminModerationController } from './admin-moderation.controller.js';
import { AdminOfferController } from './admin-offer.controller.js';
import { AdminPlanService } from './admin-plan.service.js';
import { AdminProductService } from './admin-product.service.js';
import { AdminPromoCodeService } from './admin-promo-code.service.js';
import { AdminRewardService } from './admin-reward.service.js';
import { AdminSalonService } from './admin-salon.service.js';
import { AdminSettingService } from './admin-setting.service.js';
import { AdminUserService } from './admin-user.service.js';
import { AuditService } from './audit.service.js';

@Module({
  imports: [
    BookingModule,
    CatalogueModule,
    FilesModule,
    IdentityModule,
    NotificationsModule,
    ShopModule,
  ],
  controllers: [
    AdminBookingController,
    AdminHairstyleController,
    AdminContentController,
    AdminModerationController,
    AdminOfferController,
  ],
  providers: [
    AdminAnnouncementService,
    AdminCategoryService,
    AdminHairstyleService,
    AdminPlanService,
    AdminProductService,
    AdminPromoCodeService,
    AdminRewardService,
    AdminSalonService,
    AdminSettingService,
    AdminUserService,
    AuditService,
  ],
})
export class AdminModule {}
