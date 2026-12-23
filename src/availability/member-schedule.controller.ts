import { Body, Controller, Delete, Get, Param, Put } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import {
  MyAvailabilityDto,
  SaveDayOffDto,
  SaveSpecialHoursDto,
  SaveWeeklyHoursDto,
} from './my-availability.contracts.js';
import { MemberDayParamsDto, MemberParamsDto } from './salon-hours.contracts.js';
import { SalonHoursService } from './salon-hours.service.js';

// The same calls as /me/availability, made by the owner for someone of the team.
@Roles('salon_owner')
@ApiTags('member hours')
@Controller('salons/:salonId/hairdressers/:hairdresserId/schedule')
export class MemberScheduleController {
  constructor(private readonly hours: SalonHoursService) {}

  @Roles('hairdresser', 'salon_owner')
  @Get()
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  read(
    @CurrentUser() user: CurrentUserData,
    @Param() params: MemberParamsDto,
  ): Promise<MyAvailabilityDto> {
    return this.hours.readMember(user.userId, params);
  }

  @Put('weekly')
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  saveWeekly(
    @CurrentUser() user: CurrentUserData,
    @Param() params: MemberParamsDto,
    @Body() input: SaveWeeklyHoursDto,
  ): Promise<MyAvailabilityDto> {
    return this.hours.changeMember(user.userId, params, (calendars, id) =>
      calendars.saveWeekly(id, input.weeklyHours),
    );
  }

  @Put('days-off/:date')
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  saveDayOff(
    @CurrentUser() user: CurrentUserData,
    @Param() params: MemberDayParamsDto,
    @Body() input: SaveDayOffDto,
  ): Promise<MyAvailabilityDto> {
    return this.hours.changeMember(user.userId, params, (calendars, id) =>
      calendars.saveDayOff(id, params.date, input.label),
    );
  }

  @Delete('days-off/:date')
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  removeDayOff(
    @CurrentUser() user: CurrentUserData,
    @Param() params: MemberDayParamsDto,
  ): Promise<MyAvailabilityDto> {
    return this.hours.changeMember(user.userId, params, (calendars, id) =>
      calendars.removeDayOff(id, params.date),
    );
  }

  @Put('special-hours/:date')
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  saveSpecialHours(
    @CurrentUser() user: CurrentUserData,
    @Param() params: MemberDayParamsDto,
    @Body() input: SaveSpecialHoursDto,
  ): Promise<MyAvailabilityDto> {
    return this.hours.changeMember(user.userId, params, (calendars, id) =>
      calendars.saveSpecialHours(id, params.date, input.hours),
    );
  }

  @Delete('special-hours/:date')
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  removeSpecialHours(
    @CurrentUser() user: CurrentUserData,
    @Param() params: MemberDayParamsDto,
  ): Promise<MyAvailabilityDto> {
    return this.hours.changeMember(user.userId, params, (calendars, id) =>
      calendars.saveSpecialHours(id, params.date, []),
    );
  }
}
