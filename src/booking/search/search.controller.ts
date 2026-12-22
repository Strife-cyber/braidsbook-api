import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../../auth/auth.decorators.js';
import { ReservationDto, ReservationParamsDto } from '../reservation.contracts.js';
import { ChooseOfferDto, ReservationSearchDto, SearchOfferListDto } from './search.contracts.js';
import { SearchAnswerService } from './search-answer.service.js';
import { SearchChoiceService } from './search-choice.service.js';

@ApiTags('reservation search')
@Controller()
export class SearchController {
  constructor(
    private readonly choices: SearchChoiceService,
    private readonly answers: SearchAnswerService,
  ) {}

  @Roles('client')
  @Get('reservations/:reservationId/search')
  @ZodSerializerDto(ReservationSearchDto)
  @ApiOkResponse({ type: ReservationSearchDto })
  read(
    @CurrentUser() user: CurrentUserData,
    @Param() params: ReservationParamsDto,
  ): Promise<ReservationSearchDto> {
    return this.choices.read(user.userId, params.reservationId);
  }

  // Answers the new reservation.
  @Roles('client')
  @Post('reservations/:reservationId/search/choose')
  @HttpCode(200)
  @ZodSerializerDto(ReservationDto)
  @ApiOkResponse({ type: ReservationDto })
  choose(
    @CurrentUser() user: CurrentUserData,
    @Param() params: ReservationParamsDto,
    @Body() input: ChooseOfferDto,
  ): Promise<ReservationDto> {
    return this.choices.choose(user.userId, params.reservationId, input.hairdresserId);
  }

  @Roles('client')
  @Post('reservations/:reservationId/search/stop')
  @HttpCode(204)
  @ApiNoContentResponse()
  stop(@CurrentUser() user: CurrentUserData, @Param() params: ReservationParamsDto): Promise<void> {
    return this.choices.stop(user.userId, params.reservationId);
  }

  @Roles('hairdresser')
  @Get('me/search-offers')
  @ZodSerializerDto(SearchOfferListDto)
  @ApiOkResponse({ type: SearchOfferListDto })
  offers(@CurrentUser() user: CurrentUserData): Promise<SearchOfferListDto> {
    return this.answers.list(user.userId);
  }

  @Roles('hairdresser')
  @Post('me/search-offers/:reservationId/accept')
  @HttpCode(204)
  @ApiNoContentResponse()
  accept(
    @CurrentUser() user: CurrentUserData,
    @Param() params: ReservationParamsDto,
  ): Promise<void> {
    return this.answers.accept(user.userId, params.reservationId);
  }

  @Roles('hairdresser')
  @Post('me/search-offers/:reservationId/decline')
  @HttpCode(204)
  @ApiNoContentResponse()
  decline(
    @CurrentUser() user: CurrentUserData,
    @Param() params: ReservationParamsDto,
  ): Promise<void> {
    return this.answers.decline(user.userId, params.reservationId);
  }
}
