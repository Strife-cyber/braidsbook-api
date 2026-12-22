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
import { SalonDayParamsDto, SalonHoursParamsDto } from './salon-hours.contracts.js';
import { SalonHoursService } from './salon-hours.service.js';

// The same calls as /me/availability, for the salon. Every change answers the whole.
@Roles('salon_owner')
@ApiTags('salon hours')
@Controller('salons/:salonId/opening-hours')
export class SalonHoursController {
  constructor(private readonly hours: SalonHoursService) {}

  @Roles('hairdresser', 'salon_owner')
  @Get()
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  read(
    @CurrentUser() user: CurrentUserData,
    @Param() params: SalonHoursParamsDto,
  ): Promise<MyAvailabilityDto> {
    return this.hours.read(user.userId, params.salonId);
  }

  @Put('weekly')
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  saveWeekly(
    @CurrentUser() user: CurrentUserData,
    @Param() params: SalonHoursParamsDto,
    @Body() input: SaveWeeklyHoursDto,
  ): Promise<MyAvailabilityDto> {
    return this.hours.change(user.userId, params.salonId, (calendars, id) =>
      calendars.saveWeekly(id, input.weeklyHours),
    );
  }

  @Put('days-off/:date')
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  saveDayOff(
    @CurrentUser() user: CurrentUserData,
    @Param() params: SalonDayParamsDto,
    @Body() input: SaveDayOffDto,
  ): Promise<MyAvailabilityDto> {
    return this.hours.change(user.userId, params.salonId, (calendars, id) =>
      calendars.saveDayOff(id, params.date, input.label),
    );
  }

  @Delete('days-off/:date')
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  removeDayOff(
    @CurrentUser() user: CurrentUserData,
    @Param() params: SalonDayParamsDto,
  ): Promise<MyAvailabilityDto> {
    return this.hours.change(user.userId, params.salonId, (calendars, id) =>
      calendars.removeDayOff(id, params.date),
    );
  }

  @Put('special-hours/:date')
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  saveSpecialHours(
    @CurrentUser() user: CurrentUserData,
    @Param() params: SalonDayParamsDto,
    @Body() input: SaveSpecialHoursDto,
  ): Promise<MyAvailabilityDto> {
    return this.hours.change(user.userId, params.salonId, (calendars, id) =>
      calendars.saveSpecialHours(id, params.date, input.hours),
    );
  }

  @Delete('special-hours/:date')
  @ZodSerializerDto(MyAvailabilityDto)
  @ApiOkResponse({ type: MyAvailabilityDto })
  removeSpecialHours(
    @CurrentUser() user: CurrentUserData,
    @Param() params: SalonDayParamsDto,
  ): Promise<MyAvailabilityDto> {
    return this.hours.change(user.userId, params.salonId, (calendars, id) =>
      calendars.saveSpecialHours(id, params.date, []),
    );
  }
}
