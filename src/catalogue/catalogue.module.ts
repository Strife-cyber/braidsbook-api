import { Module } from '@nestjs/common';
import { HairstyleController } from './hairstyle.controller.js';
import { HairstyleService } from './hairstyle.service.js';

@Module({
  controllers: [HairstyleController],
  providers: [HairstyleService],
  exports: [HairstyleService],
})
export class CatalogueModule {}
