import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../../auth/auth.decorators.js';
import { SalonParamsDto } from '../../professionals/salon.contracts.js';
import { SalonDashboardService } from './salon-dashboard.service.js';
import { SalonDashboardDto, SalonStatsDto } from './salon-stats.contracts.js';
import { SalonStatsService } from './salon-stats.service.js';
import { StatsQueryDto } from './stats.contracts.js';

@Roles('salon_owner')
@ApiTags('salon stats')
@Controller('salons/:salonId')
export class SalonStatsController {
  constructor(
    private readonly dashboard: SalonDashboardService,
    private readonly stats: SalonStatsService,
  ) {}

  @Get('dashboard/summary')
  @ZodSerializerDto(SalonDashboardDto)
  @ApiOkResponse({ type: SalonDashboardDto })
  readDashboard(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonParamsDto,
  ): Promise<SalonDashboardDto> {
    return this.dashboard.read(user.userId, salonId);
  }

  @Get('stats')
  @ZodSerializerDto(SalonStatsDto)
  @ApiOkResponse({ type: SalonStatsDto })
  read(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonParamsDto,
    @Query() { period }: StatsQueryDto,
  ): Promise<SalonStatsDto> {
    return this.stats.of(user.userId, salonId, period);
  }
}
