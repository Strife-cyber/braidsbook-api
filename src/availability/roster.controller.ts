import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { RosterDto, RosterQueryDto } from './roster.contracts.js';
import { RosterService } from './roster.service.js';
import { SalonHoursParamsDto } from './salon-hours.contracts.js';

@ApiTags('salon hours')
@Controller('salons/:salonId/roster')
export class RosterController {
  constructor(private readonly roster: RosterService) {}

  @Roles('hairdresser', 'salon_owner')
  @Get()
  @ZodSerializerDto(RosterDto)
  @ApiOkResponse({ type: RosterDto })
  readRoster(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonHoursParamsDto,
    @Query() query: RosterQueryDto,
  ): Promise<RosterDto> {
    return this.roster.read(user.userId, salonId, query);
  }
}
