import { Module } from '@nestjs/common';
import { CountryController } from './country.controller.js';
import { CountryService } from './country.service.js';
import { HomeController } from './home.controller.js';
import { HomeService } from './home.service.js';
import { PlaceService } from './place.service.js';

@Module({
  controllers: [CountryController, HomeController],
  providers: [CountryService, HomeService, PlaceService],
  exports: [HomeService, PlaceService],
})
export class GeographyModule {}
