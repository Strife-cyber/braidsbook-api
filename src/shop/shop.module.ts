import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module.js';
import { GeographyModule } from '../geography/geography.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AnnouncementController } from './announcement.controller.js';
import { AnnouncementService } from './announcement.service.js';
import { MyProductService } from './my-product.service.js';
import { OrderController } from './order.controller.js';
import { OrderService } from './order.service.js';
import { OrderNotices } from './order-notices.service.js';
import { OrderReader } from './order-reader.service.js';
import { ProductController } from './product.controller.js';
import { ProductReader } from './product-reader.service.js';

@Module({
  imports: [FilesModule, GeographyModule, NotificationsModule],
  controllers: [AnnouncementController, OrderController, ProductController],
  providers: [
    AnnouncementService,
    MyProductService,
    OrderNotices,
    OrderReader,
    OrderService,
    ProductReader,
  ],
})
export class ShopModule {}
