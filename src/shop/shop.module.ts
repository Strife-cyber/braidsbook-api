import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module.js';
import { AnnouncementController } from './announcement.controller.js';
import { AnnouncementService } from './announcement.service.js';
import { MyProductService } from './my-product.service.js';
import { ProductController } from './product.controller.js';
import { ProductReader } from './product-reader.service.js';

@Module({
  imports: [FilesModule],
  controllers: [AnnouncementController, ProductController],
  providers: [AnnouncementService, MyProductService, ProductReader],
})
export class ShopModule {}
