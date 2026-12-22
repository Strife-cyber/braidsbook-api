import { Module } from '@nestjs/common';
import { ProfessionalsModule } from '../professionals/professionals.module.js';
import { ArticleService } from './article.service.js';
import { CityService } from './city.service.js';
import { ContactController } from './contact.controller.js';
import { ContactService } from './contact.service.js';
import { WebsiteController } from './website.controller.js';

@Module({
  imports: [ProfessionalsModule],
  controllers: [WebsiteController, ContactController],
  providers: [ArticleService, CityService, ContactService],
  exports: [CityService],
})
export class WebsiteModule {}
