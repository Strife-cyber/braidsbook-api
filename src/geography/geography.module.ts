import { Module } from '@nestjs/common';
import { CountryController } from './country.controller.js';
import { CountryService } from './country.service.js';
import { PlaceService } from './place.service.js';

@Module({
  controllers: [CountryController],
  providers: [CountryService, PlaceService],
  exports: [PlaceService],
})
export class GeographyModule {}
