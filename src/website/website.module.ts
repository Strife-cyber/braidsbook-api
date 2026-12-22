import { Module } from '@nestjs/common';
import { ProfessionalsModule } from '../professionals/professionals.module.js';
import { ArticleService } from './article.service.js';
import { CityService } from './city.service.js';
import { WebsiteController } from './website.controller.js';

@Module({
  imports: [ProfessionalsModule],
  controllers: [WebsiteController],
  providers: [ArticleService, CityService],
  exports: [CityService],
})
export class WebsiteModule {}
