import { Module } from '@nestjs/common';
import { AvailabilityModule } from '../availability/availability.module.js';
import { CatalogueModule } from '../catalogue/catalogue.module.js';
import { GeographyModule } from '../geography/geography.module.js';
import { RecommendationController } from './recommendation.controller.js';
import { RecommendationService } from './recommendation.service.js';

@Module({
  imports: [AvailabilityModule, CatalogueModule, GeographyModule],
  controllers: [RecommendationController],
  providers: [RecommendationService],
})
export class RecommendationsModule {}
