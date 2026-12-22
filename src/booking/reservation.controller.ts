import { Body, Controller, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { CreateReservationService } from './create-reservation.service.js';
import { CreateReservationDto, ReservationDto } from './reservation.contracts.js';

@ApiTags('reservations')
@Controller('reservations')
export class ReservationController {
  constructor(private readonly creation: CreateReservationService) {}

  @Roles('client')
  @Post()
  @ZodSerializerDto(ReservationDto)
  @ApiCreatedResponse({ type: ReservationDto })
  create(
    @CurrentUser() user: CurrentUserData,
    @Body() input: CreateReservationDto,
  ): Promise<ReservationDto> {
    return this.creation.create(user.userId, input);
  }
}
