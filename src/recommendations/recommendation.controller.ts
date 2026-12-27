import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { ListRecommendationsDto, RecommendationListDto } from './recommendation.contracts.js';
import { RecommendationService } from './recommendation.service.js';

@Roles('client')
@ApiTags('recommendations')
@Controller('recommendations')
export class RecommendationController {
  constructor(private readonly recommendations: RecommendationService) {}

  @Get('hairstyles')
  @ZodSerializerDto(RecommendationListDto)
  @ApiOkResponse({ type: RecommendationListDto })
  listHairstyles(
    @CurrentUser() user: CurrentUserData,
    @Query() query: ListRecommendationsDto,
  ): Promise<RecommendationListDto> {
    return this.recommendations.hairstylesFor(user.userId, query);
  }
}
