import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../../auth/auth.decorators.js';
import { SalonParamsDto } from '../../professionals/salon.contracts.js';
import {
  SalonClientDetailDto,
  SalonClientPageDto,
  SalonClientParamsDto,
  SalonClientQueryDto,
} from './salon-client.contracts.js';
import { SalonClientService } from './salon-client.service.js';

@Roles('salon_owner')
@ApiTags('salon clients')
@Controller('salons/:salonId/clients')
export class SalonClientController {
  constructor(private readonly clients: SalonClientService) {}

  @Get()
  @ZodSerializerDto(SalonClientPageDto)
  @ApiOkResponse({ type: SalonClientPageDto })
  list(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonParamsDto,
    @Query() query: SalonClientQueryDto,
  ): Promise<SalonClientPageDto> {
    return this.clients.list(user.userId, salonId, query);
  }

  @Get(':clientId')
  @ZodSerializerDto(SalonClientDetailDto)
  @ApiOkResponse({ type: SalonClientDetailDto })
  getById(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId, clientId }: SalonClientParamsDto,
  ): Promise<SalonClientDetailDto> {
    return this.clients.one(user.userId, salonId, clientId);
  }
}
