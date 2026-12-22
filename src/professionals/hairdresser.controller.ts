import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { Public } from '../auth/auth.decorators.js';
import {
  HairdresserPageDto,
  HairdresserParamsDto,
  HairdresserProfileDto,
  HairdresserServiceParamsDto,
  ListHairdressersDto,
  OfferedServiceDetailDto,
} from './hairdresser.contracts.js';
import { HairdresserService } from './hairdresser.service.js';

@Public()
@ApiTags('hairdressers')
@Controller('hairdressers')
export class HairdresserController {
  constructor(private readonly hairdressers: HairdresserService) {}

  @Get()
  @ZodSerializerDto(HairdresserPageDto)
  @ApiOkResponse({ type: HairdresserPageDto })
  list(@Query() query: ListHairdressersDto): Promise<HairdresserPageDto> {
    return this.hairdressers.list(query);
  }

  @Get(':hairdresserId')
  @ZodSerializerDto(HairdresserProfileDto)
  @ApiOkResponse({ type: HairdresserProfileDto })
  profile(@Param() params: HairdresserParamsDto): Promise<HairdresserProfileDto> {
    return this.hairdressers.profile(params.hairdresserId);
  }

  @Get(':hairdresserId/services/:serviceId')
  @ZodSerializerDto(OfferedServiceDetailDto)
  @ApiOkResponse({ type: OfferedServiceDetailDto })
  service(@Param() params: HairdresserServiceParamsDto): Promise<OfferedServiceDetailDto> {
    return this.hairdressers.service(params.hairdresserId, params.serviceId);
  }
}
