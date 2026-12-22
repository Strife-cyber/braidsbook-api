import { Body, Controller, Get, Param, Put, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Public, Roles } from '../auth/auth.decorators.js';
import { ReservationParamsDto } from '../booking/reservation.contracts.js';
import { HairdresserParamsDto } from '../professionals/hairdresser.contracts.js';
import { SalonParamsDto } from '../professionals/salon.contracts.js';
import {
  ListReviewsDto,
  ReviewDto,
  ReviewPageDto,
  ReviewSummaryDto,
  WriteReviewDto,
} from './review.contracts.js';
import { ReviewService } from './review.service.js';

@ApiTags('reviews')
@Controller()
export class ReviewController {
  constructor(private readonly reviews: ReviewService) {}

  // Writes the review of this booking, or replaces it.
  @Roles('client')
  @Put('reservations/:reservationId/review')
  @ZodSerializerDto(ReviewDto)
  @ApiOkResponse({ type: ReviewDto })
  write(
    @CurrentUser() user: CurrentUserData,
    @Param() params: ReservationParamsDto,
    @Body() input: WriteReviewDto,
  ): Promise<ReviewDto> {
    return this.reviews.write(user.userId, params.reservationId, input);
  }

  @Public()
  @Get('hairdressers/:hairdresserId/reviews')
  @ZodSerializerDto(ReviewPageDto)
  @ApiOkResponse({ type: ReviewPageDto })
  ofHairdresser(
    @Param() params: HairdresserParamsDto,
    @Query() query: ListReviewsDto,
  ): Promise<ReviewPageDto> {
    return this.reviews.ofHairdresser(params.hairdresserId, query);
  }

  @Public()
  @Get('salons/:salonId/reviews')
  @ZodSerializerDto(ReviewPageDto)
  @ApiOkResponse({ type: ReviewPageDto })
  ofSalon(@Param() params: SalonParamsDto, @Query() query: ListReviewsDto): Promise<ReviewPageDto> {
    return this.reviews.ofSalon(params.salonId, query);
  }

  @Public()
  @Get('salons/:salonId/reviews/summary')
  @ZodSerializerDto(ReviewSummaryDto)
  @ApiOkResponse({ type: ReviewSummaryDto })
  salonSummary(@Param() params: SalonParamsDto): Promise<ReviewSummaryDto> {
    return this.reviews.salonSummary(params.salonId);
  }
}
