import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../../auth/auth.decorators.js';
import { StatsDto, StatsQueryDto } from './stats.contracts.js';
import { StatsService } from './stats.service.js';

@Roles('hairdresser')
@ApiTags('my stats')
@Controller('me/stats')
export class StatsController {
  constructor(private readonly stats: StatsService) {}

  @Get()
  @ZodSerializerDto(StatsDto)
  @ApiOkResponse({ type: StatsDto })
  read(@CurrentUser() user: CurrentUserData, @Query() query: StatsQueryDto): Promise<StatsDto> {
    return this.stats.of(user.userId, query.period);
  }
}
