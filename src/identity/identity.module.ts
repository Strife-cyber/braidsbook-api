import { Module } from '@nestjs/common';
import { PlaceService } from '../geography/place.service.js';
import { RegistrationController } from './registration.controller.js';
import { RegistrationService } from './registration.service.js';

@Module({
  controllers: [RegistrationController],
  providers: [RegistrationService, PlaceService],
})
export class IdentityModule {}
