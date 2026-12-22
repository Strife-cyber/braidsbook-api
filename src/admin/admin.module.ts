import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ShopModule } from '../shop/shop.module.js';
import { AdminModerationController } from './admin-moderation.controller.js';
import { AdminProductService } from './admin-product.service.js';
import { AdminSalonService } from './admin-salon.service.js';
import { AdminUserService } from './admin-user.service.js';
import { AuditService } from './audit.service.js';

@Module({
  imports: [IdentityModule, NotificationsModule, ShopModule],
  controllers: [AdminModerationController],
  providers: [AdminProductService, AdminSalonService, AdminUserService, AuditService],
})
export class AdminModule {}
