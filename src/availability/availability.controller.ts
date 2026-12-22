import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { Public } from '../auth/auth.decorators.js';
import { HairdresserParamsDto } from '../professionals/hairdresser.contracts.js';
import { SalonParamsDto } from '../professionals/salon.contracts.js';
import {
  AvailabilityDto,
  AvailabilityQueryDto,
  SalonAvailabilityDto,
  SalonAvailabilityQueryDto,
} from './availability.contracts.js';
import { AvailabilityService } from './availability.service.js';

@Public()
@ApiTags('availability')
@Controller()
export class AvailabilityController {
  constructor(private readonly availability: AvailabilityService) {}

  @Get('hairdressers/:hairdresserId/availability')
  @ZodSerializerDto(AvailabilityDto)
  @ApiOkResponse({ type: AvailabilityDto })
  ofHairdresser(
    @Param() params: HairdresserParamsDto,
    @Query() query: AvailabilityQueryDto,
  ): Promise<AvailabilityDto> {
    return this.availability.ofHairdresser(params.hairdresserId, query);
  }

  @Get('salons/:salonId/availability')
  @ZodSerializerDto(SalonAvailabilityDto)
  @ApiOkResponse({ type: SalonAvailabilityDto })
  ofSalon(
    @Param() params: SalonParamsDto,
    @Query() query: SalonAvailabilityQueryDto,
  ): Promise<SalonAvailabilityDto> {
    return this.availability.ofSalon(params.salonId, query);
  }
}
