import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { SalonParamsDto } from '../professionals/salon.contracts.js';
import { CreateReservationService } from './create-reservation.service.js';
import {
  CreateReservationDto,
  ListReservationsDto,
  ListSalonReservationsDto,
  ReservationDto,
  ReservationPageDto,
  ReservationParamsDto,
} from './reservation.contracts.js';
import { ReservationService } from './reservation.service.js';

@ApiTags('reservations')
@Controller()
export class ReservationController {
  constructor(
    private readonly creation: CreateReservationService,
    private readonly reservations: ReservationService,
  ) {}

  @Roles('client')
  @Post('reservations')
  @ZodSerializerDto(ReservationDto)
  @ApiCreatedResponse({ type: ReservationDto })
  create(
    @CurrentUser() user: CurrentUserData,
    @Body() input: CreateReservationDto,
  ): Promise<ReservationDto> {
    return this.creation.create(user.userId, input);
  }

  @Roles('client', 'hairdresser', 'salon_owner')
  @Get('reservations')
  @ZodSerializerDto(ReservationPageDto)
  @ApiOkResponse({ type: ReservationPageDto })
  list(
    @CurrentUser() user: CurrentUserData,
    @Query() query: ListReservationsDto,
  ): Promise<ReservationPageDto> {
    return this.reservations.list(user, query);
  }

  @Roles('client', 'hairdresser', 'salon_owner')
  @Get('reservations/:reservationId')
  @ZodSerializerDto(ReservationDto)
  @ApiOkResponse({ type: ReservationDto })
  getById(
    @CurrentUser() user: CurrentUserData,
    @Param() params: ReservationParamsDto,
  ): Promise<ReservationDto> {
    return this.reservations.one(user, params.reservationId);
  }

  @Roles('salon_owner')
  @Get('salons/:salonId/reservations')
  @ZodSerializerDto(ReservationPageDto)
  @ApiOkResponse({ type: ReservationPageDto })
  ofSalon(
    @CurrentUser() user: CurrentUserData,
    @Param() params: SalonParamsDto,
    @Query() query: ListSalonReservationsDto,
  ): Promise<ReservationPageDto> {
    return this.reservations.ofSalon(user.userId, params.salonId, query);
  }
}
