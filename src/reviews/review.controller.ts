import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { Public } from '../auth/auth.decorators.js';
import { HairdresserParamsDto } from '../professionals/hairdresser.contracts.js';
import { SalonParamsDto } from '../professionals/salon.contracts.js';
import { ListReviewsDto, ReviewPageDto, ReviewSummaryDto } from './review.contracts.js';
import { ReviewService } from './review.service.js';

@Public()
@ApiTags('reviews')
@Controller()
export class ReviewController {
  constructor(private readonly reviews: ReviewService) {}

  @Get('hairdressers/:hairdresserId/reviews')
  @ZodSerializerDto(ReviewPageDto)
  @ApiOkResponse({ type: ReviewPageDto })
  ofHairdresser(
    @Param() params: HairdresserParamsDto,
    @Query() query: ListReviewsDto,
  ): Promise<ReviewPageDto> {
    return this.reviews.ofHairdresser(params.hairdresserId, query);
  }

  @Get('salons/:salonId/reviews')
  @ZodSerializerDto(ReviewPageDto)
  @ApiOkResponse({ type: ReviewPageDto })
  ofSalon(@Param() params: SalonParamsDto, @Query() query: ListReviewsDto): Promise<ReviewPageDto> {
    return this.reviews.ofSalon(params.salonId, query);
  }

  @Get('salons/:salonId/reviews/summary')
  @ZodSerializerDto(ReviewSummaryDto)
  @ApiOkResponse({ type: ReviewSummaryDto })
  salonSummary(@Param() params: SalonParamsDto): Promise<ReviewSummaryDto> {
    return this.reviews.salonSummary(params.salonId);
  }
}
