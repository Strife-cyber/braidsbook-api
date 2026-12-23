import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { Roles } from '../auth/auth.decorators.js';
import {
  ListAllReservationsDto,
  ReservationDto,
  ReservationPageDto,
  ReservationParamsDto,
} from '../booking/reservation.contracts.js';
import { ReservationService } from '../booking/reservation.service.js';
import {
  PlatformStatsDto,
  PlatformStatsQueryDto,
} from '../booking/stats/platform-stats.contracts.js';
import { PlatformStatsService } from '../booking/stats/platform-stats.service.js';

// Read only: a booking is changed by the people it concerns.
@Roles('admin', 'super_admin')
@ApiTags('admin reservations')
@Controller('admin')
export class AdminBookingController {
  constructor(
    private readonly reservations: ReservationService,
    private readonly stats: PlatformStatsService,
  ) {}

  @Get('reservations')
  @ZodSerializerDto(ReservationPageDto)
  @ApiOkResponse({ type: ReservationPageDto })
  list(@Query() query: ListAllReservationsDto): Promise<ReservationPageDto> {
    return this.reservations.listAll(query);
  }

  @Get('reservations/:reservationId')
  @ZodSerializerDto(ReservationDto)
  @ApiOkResponse({ type: ReservationDto })
  getById(@Param() { reservationId }: ReservationParamsDto): Promise<ReservationDto> {
    return this.reservations.any(reservationId);
  }

  @Get('stats')
  @ZodSerializerDto(PlatformStatsDto)
  @ApiOkResponse({ type: PlatformStatsDto })
  platformStats(@Query() query: PlatformStatsQueryDto): Promise<PlatformStatsDto> {
    return this.stats.read(query);
  }
}
