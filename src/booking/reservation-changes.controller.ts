import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { ChangeReservationService } from './change-reservation.service.js';
import {
  CancelReservationDto,
  ProposeTimeDto,
  ReservationDto,
  ReservationParamsDto,
} from './reservation.contracts.js';

@ApiTags('reservations')
@Controller('reservations/:reservationId')
export class ReservationChangesController {
  constructor(private readonly changes: ChangeReservationService) {}

  @Roles('hairdresser', 'salon_owner')
  @Post('accept')
  @HttpCode(200)
  @ZodSerializerDto(ReservationDto)
  @ApiOkResponse({ type: ReservationDto })
  accept(@CurrentUser() user: CurrentUserData, @Param() { reservationId }: ReservationParamsDto) {
    return this.changes.change(user, reservationId, 'accept');
  }

  @Roles('hairdresser', 'salon_owner')
  @Post('refuse')
  @HttpCode(200)
  @ZodSerializerDto(ReservationDto)
  @ApiOkResponse({ type: ReservationDto })
  refuse(@CurrentUser() user: CurrentUserData, @Param() { reservationId }: ReservationParamsDto) {
    return this.changes.change(user, reservationId, 'refuse');
  }

  @Roles('client', 'hairdresser', 'salon_owner')
  @Post('cancel')
  @HttpCode(200)
  @ZodSerializerDto(ReservationDto)
  @ApiOkResponse({ type: ReservationDto })
  cancel(
    @CurrentUser() user: CurrentUserData,
    @Param() { reservationId }: ReservationParamsDto,
    @Body() input: CancelReservationDto,
  ) {
    return this.changes.cancel(user, reservationId, input.reason);
  }

  @Roles('hairdresser', 'salon_owner')
  @Post('complete')
  @HttpCode(200)
  @ZodSerializerDto(ReservationDto)
  @ApiOkResponse({ type: ReservationDto })
  complete(@CurrentUser() user: CurrentUserData, @Param() { reservationId }: ReservationParamsDto) {
    return this.changes.change(user, reservationId, 'complete');
  }

  @Roles('hairdresser', 'salon_owner')
  @Post('no-show')
  @HttpCode(200)
  @ZodSerializerDto(ReservationDto)
  @ApiOkResponse({ type: ReservationDto })
  noShow(@CurrentUser() user: CurrentUserData, @Param() { reservationId }: ReservationParamsDto) {
    return this.changes.change(user, reservationId, 'noShow');
  }

  @Roles('hairdresser', 'salon_owner')
  @Post('reschedule-proposal')
  @HttpCode(200)
  @ZodSerializerDto(ReservationDto)
  @ApiOkResponse({ type: ReservationDto })
  propose(
    @CurrentUser() user: CurrentUserData,
    @Param() { reservationId }: ReservationParamsDto,
    @Body() input: ProposeTimeDto,
  ) {
    return this.changes.propose(user, reservationId, input);
  }

  @Roles('client')
  @Post('reschedule-proposal/accept')
  @HttpCode(200)
  @ZodSerializerDto(ReservationDto)
  @ApiOkResponse({ type: ReservationDto })
  acceptProposal(
    @CurrentUser() user: CurrentUserData,
    @Param() { reservationId }: ReservationParamsDto,
  ) {
    return this.changes.acceptProposal(user, reservationId);
  }

  @Roles('client')
  @Post('reschedule-proposal/refuse')
  @HttpCode(200)
  @ZodSerializerDto(ReservationDto)
  @ApiOkResponse({ type: ReservationDto })
  refuseProposal(
    @CurrentUser() user: CurrentUserData,
    @Param() { reservationId }: ReservationParamsDto,
  ) {
    return this.changes.refuseProposal(user, reservationId);
  }
}
