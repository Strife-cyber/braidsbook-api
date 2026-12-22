import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ShopModule } from '../shop/shop.module.js';
import { AdminAnnouncementService } from './admin-announcement.service.js';
import { AdminCategoryService } from './admin-category.service.js';
import { AdminContentController } from './admin-content.controller.js';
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
  imports: [FilesModule, IdentityModule, NotificationsModule, ShopModule],
  controllers: [AdminContentController, AdminModerationController, AdminOfferController],
  providers: [
    AdminAnnouncementService,
    AdminCategoryService,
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
