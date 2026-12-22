import { Body, Controller, Delete, Get, Param, Put } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import {
  DateParamsDto,
  MyAvailabilityDto,
  SaveDayOffDto,
  SaveSpecialHoursDto,
  SaveWeeklyHoursDto,
} from './my-availability.contracts.js';
import { MyAvailabilityService } from './my-availability.service.js';

// Every change answers the whole availability.
@Roles('hairdresser')
@ApiTags('my availability')
@Controller('me/availability')
export class MyAvailabilityController {
  constructor(private readonly availability: MyAvailabilityService) {}

  @Get()
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  read(@CurrentUser() user: CurrentUserData): Promise<MyAvailabilityDto> {
    return this.availability.read(user.userId);
  }

  @Put('weekly')
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  saveWeekly(
    @CurrentUser() user: CurrentUserData,
    @Body() input: SaveWeeklyHoursDto,
  ): Promise<MyAvailabilityDto> {
    return this.availability.change(user.userId, (calendars, id) =>
      calendars.saveWeekly(id, input.weeklyHours),
    );
  }

  @Put('days-off/:date')
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  saveDayOff(
    @CurrentUser() user: CurrentUserData,
    @Param() params: DateParamsDto,
    @Body() input: SaveDayOffDto,
  ): Promise<MyAvailabilityDto> {
    return this.availability.change(user.userId, (calendars, id) =>
      calendars.saveDayOff(id, params.date, input.label),
    );
  }

  @Delete('days-off/:date')
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  removeDayOff(
    @CurrentUser() user: CurrentUserData,
    @Param() params: DateParamsDto,
  ): Promise<MyAvailabilityDto> {
    return this.availability.change(user.userId, (calendars, id) =>
      calendars.removeDayOff(id, params.date),
    );
  }

  @Put('special-hours/:date')
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  saveSpecialHours(
    @CurrentUser() user: CurrentUserData,
    @Param() params: DateParamsDto,
    @Body() input: SaveSpecialHoursDto,
  ): Promise<MyAvailabilityDto> {
    return this.availability.change(user.userId, (calendars, id) =>
      calendars.saveSpecialHours(id, params.date, input.hours),
    );
  }

  @Delete('special-hours/:date')
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  removeSpecialHours(
    @CurrentUser() user: CurrentUserData,
    @Param() params: DateParamsDto,
  ): Promise<MyAvailabilityDto> {
    return this.availability.change(user.userId, (calendars, id) =>
      calendars.saveSpecialHours(id, params.date, []),
    );
  }
}
