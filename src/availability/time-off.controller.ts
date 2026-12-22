import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { MemberParamsDto, SalonHoursParamsDto } from './salon-hours.contracts.js';
import {
  AnswerTimeOffDto,
  MyTimeOffParamsDto,
  MyTimeOffQueryDto,
  RequestTimeOffDto,
  SalonTimeOffParamsDto,
  SalonTimeOffQueryDto,
  TimeOffDto,
  TimeOffPageDto,
} from './time-off.contracts.js';
import { TimeOffService } from './time-off.service.js';
import { TimeOffReader } from './time-off-reader.service.js';

@ApiTags('time off')
@Controller()
export class TimeOffController {
  constructor(
    private readonly reader: TimeOffReader,
    private readonly timeOff: TimeOffService,
  ) {}

  @Roles('hairdresser')
  @Get('me/time-off')
  @ZodSerializerDto(TimeOffPageDto)
  @ApiOkResponse({ type: TimeOffPageDto })
  mine(
    @CurrentUser() user: CurrentUserData,
    @Query() query: MyTimeOffQueryDto,
  ): Promise<TimeOffPageDto> {
    return this.reader.mine(user.userId, query);
  }

  @Roles('hairdresser')
  @Post('me/time-off')
  @ZodSerializerDto(TimeOffDto)
  @ApiCreatedResponse({ type: TimeOffDto })
  request(
    @CurrentUser() user: CurrentUserData,
    @Body() input: RequestTimeOffDto,
  ): Promise<TimeOffDto> {
    return this.timeOff.request(user.userId, input);
  }

  @Roles('hairdresser')
  @Delete('me/time-off/:timeOffId')
  @HttpCode(204)
  @ApiNoContentResponse()
  withdraw(
    @CurrentUser() user: CurrentUserData,
    @Param() { timeOffId }: MyTimeOffParamsDto,
  ): Promise<void> {
    return this.timeOff.withdraw(user.userId, timeOffId);
  }

  @Roles('salon_owner')
  @Get('salons/:salonId/time-off')
  @ZodSerializerDto(TimeOffPageDto)
  @ApiOkResponse({ type: TimeOffPageDto })
  ofSalon(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonHoursParamsDto,
    @Query() query: SalonTimeOffQueryDto,
  ): Promise<TimeOffPageDto> {
    return this.reader.ofSalon(user.userId, salonId, query);
  }

  @Roles('salon_owner')
  @Post('salons/:salonId/hairdressers/:hairdresserId/time-off')
  @ZodSerializerDto(TimeOffDto)
  @ApiCreatedResponse({ type: TimeOffDto })
  addFor(
    @CurrentUser() user: CurrentUserData,
    @Param() member: MemberParamsDto,
    @Body() input: RequestTimeOffDto,
  ): Promise<TimeOffDto> {
    return this.timeOff.addFor(user.userId, member, input);
  }

  @Roles('salon_owner')
  @Post('salons/:salonId/time-off/:timeOffId/approve')
  @HttpCode(200)
  @ZodSerializerDto(TimeOffDto)
  @ApiOkResponse({ type: TimeOffDto })
  approve(
    @CurrentUser() user: CurrentUserData,
    @Param() target: SalonTimeOffParamsDto,
    @Body() { reason }: AnswerTimeOffDto,
  ): Promise<TimeOffDto> {
    return this.timeOff.answer(user.userId, target, 'approved', reason);
  }

  @Roles('salon_owner')
  @Post('salons/:salonId/time-off/:timeOffId/reject')
  @HttpCode(200)
  @ZodSerializerDto(TimeOffDto)
  @ApiOkResponse({ type: TimeOffDto })
  reject(
    @CurrentUser() user: CurrentUserData,
    @Param() target: SalonTimeOffParamsDto,
    @Body() { reason }: AnswerTimeOffDto,
  ): Promise<TimeOffDto> {
    return this.timeOff.answer(user.userId, target, 'rejected', reason);
  }
}
