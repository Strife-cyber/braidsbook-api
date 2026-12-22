import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { Public } from '../auth/auth.decorators.js';
import {
  ListSalonsDto,
  SalonPageDto,
  SalonParamsDto,
  SalonProfileDto,
  SalonServiceListDto,
} from './salon.contracts.js';
import { SalonService } from './salon.service.js';

@Public()
@ApiTags('salons')
@Controller('salons')
export class SalonController {
  constructor(private readonly salons: SalonService) {}

  @Get()
  @ZodSerializerDto(SalonPageDto)
  @ApiOkResponse({ type: SalonPageDto })
  list(@Query() query: ListSalonsDto): Promise<SalonPageDto> {
    return this.salons.list(query);
  }

  @Get(':salonId')
  @ZodSerializerDto(SalonProfileDto)
  @ApiOkResponse({ type: SalonProfileDto })
  profile(@Param() params: SalonParamsDto): Promise<SalonProfileDto> {
    return this.salons.profile(params.salonId);
  }

  @Get(':salonId/services')
  @ZodSerializerDto(SalonServiceListDto)
  @ApiOkResponse({ type: SalonServiceListDto })
  services(@Param() params: SalonParamsDto): Promise<SalonServiceListDto> {
    return this.salons.services(params.salonId);
  }
}
