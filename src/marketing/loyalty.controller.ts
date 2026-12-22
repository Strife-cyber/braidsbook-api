import { Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import {
  CouponDto,
  CouponPageDto,
  ListCouponsDto,
  LoyaltyDto,
  RewardParamsDto,
} from './loyalty.contracts.js';
import { LoyaltyService } from './loyalty.service.js';

@Roles('client')
@ApiTags('loyalty')
@Controller('me')
export class LoyaltyController {
  constructor(private readonly loyalty: LoyaltyService) {}

  @Get('coupons')
  @ZodSerializerDto(CouponPageDto)
  @ApiOkResponse({ type: CouponPageDto })
  coupons(
    @CurrentUser() user: CurrentUserData,
    @Query() query: ListCouponsDto,
  ): Promise<CouponPageDto> {
    return this.loyalty.coupons(user.userId, query);
  }

  @Get('loyalty')
  @ZodSerializerDto(LoyaltyDto)
  @ApiOkResponse({ type: LoyaltyDto })
  read(@CurrentUser() user: CurrentUserData): Promise<LoyaltyDto> {
    return this.loyalty.read(user.userId);
  }

  @Post('loyalty/rewards/:rewardId/redeem')
  @ZodSerializerDto(CouponDto)
  @ApiCreatedResponse({ type: CouponDto })
  redeem(
    @CurrentUser() user: CurrentUserData,
    @Param() params: RewardParamsDto,
  ): Promise<CouponDto> {
    return this.loyalty.redeem(user.userId, params.rewardId);
  }
}
