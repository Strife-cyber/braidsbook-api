import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { SalonParamsDto } from '../professionals/salon.contracts.js';
import { ListTeamEventsDto, TeamEventPageDto } from './team-history.contracts.js';
import { TeamHistoryService } from './team-history.service.js';

@Roles('salon_owner')
@ApiTags('salon team')
@Controller('salons/:salonId/audit')
export class TeamHistoryController {
  constructor(private readonly history: TeamHistoryService) {}

  @Get()
  @ZodSerializerDto(TeamEventPageDto)
  @ApiOkResponse({ type: TeamEventPageDto })
  readHistory(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonParamsDto,
    @Query() query: ListTeamEventsDto,
  ): Promise<TeamEventPageDto> {
    return this.history.read(user.userId, salonId, query);
  }
}
