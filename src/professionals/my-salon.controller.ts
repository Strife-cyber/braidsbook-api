import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { MySalonDto, UpdateSalonDto } from './my-salon.contracts.js';
import { MySalonService } from './my-salon.service.js';
import { SalonParamsDto } from './salon.contracts.js';

@ApiTags('my salon')
@Controller()
export class MySalonController {
  constructor(private readonly salons: MySalonService) {}

  @Roles('hairdresser', 'salon_owner')
  @Get('me/salon')
  @ZodSerializerDto(MySalonDto)
  @ApiOkResponse({ type: MySalonDto })
  mine(@CurrentUser() user: CurrentUserData): Promise<MySalonDto> {
    return this.salons.mine(user.userId);
  }

  @Roles('salon_owner')
  @Put('salons/:salonId')
  @ZodSerializerDto(MySalonDto)
  @ApiOkResponse({ type: MySalonDto })
  update(
    @CurrentUser() user: CurrentUserData,
    @Param() params: SalonParamsDto,
    @Body() input: UpdateSalonDto,
  ): Promise<MySalonDto> {
    return this.salons.update(user, params.salonId, input);
  }
}
