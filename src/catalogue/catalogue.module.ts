import { Module } from '@nestjs/common';
import { HairstyleController } from './hairstyle.controller.js';
import { HairstyleService } from './hairstyle.service.js';
import { UsualPriceService } from './usual-price.service.js';

@Module({
  controllers: [HairstyleController],
  providers: [HairstyleService, UsualPriceService],
  exports: [HairstyleService, UsualPriceService],
})
export class CatalogueModule {}
