import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import {
  AdminPlanDto,
  AdminPlanListDto,
  AdminPromoCodeDto,
  AdminPromoCodePageDto,
  AdminRewardDto,
  AdminRewardListDto,
  AdminRewardParamsDto,
  CreatePlanDto,
  CreatePromoCodeDto,
  ListPromoCodesDto,
  PlanParamsDto,
  PromoCodeParamsDto,
  PromoCodeUsePageDto,
  PromoCodeUseQueryDto,
  SaveRewardDto,
  UpdatePlanDto,
  UpdatePromoCodeDto,
} from './admin-offer.contracts.js';
import { AdminPlanService } from './admin-plan.service.js';
import { AdminPromoCodeService } from './admin-promo-code.service.js';
import { AdminRewardService } from './admin-reward.service.js';

@Roles('admin', 'super_admin')
@ApiTags('admin offers')
@Controller('admin')
export class AdminOfferController {
  constructor(
    private readonly promoCodes: AdminPromoCodeService,
    private readonly rewards: AdminRewardService,
    private readonly plans: AdminPlanService,
  ) {}

  @Get('promo-codes')
  @ZodSerializerDto(AdminPromoCodePageDto)
  @ApiOkResponse({ type: AdminPromoCodePageDto })
  listPromoCodes(@Query() query: ListPromoCodesDto): Promise<AdminPromoCodePageDto> {
    return this.promoCodes.list(query);
  }

  @Get('promo-codes/:promoCodeId')
  @ZodSerializerDto(AdminPromoCodeDto)
  @ApiOkResponse({ type: AdminPromoCodeDto })
  getPromoCode(@Param() { promoCodeId }: PromoCodeParamsDto): Promise<AdminPromoCodeDto> {
    return this.promoCodes.one(promoCodeId);
  }

  @Get('promo-codes/:promoCodeId/uses')
  @ZodSerializerDto(PromoCodeUsePageDto)
  @ApiOkResponse({ type: PromoCodeUsePageDto })
  listPromoCodeUses(
    @Param() { promoCodeId }: PromoCodeParamsDto,
    @Query() query: PromoCodeUseQueryDto,
  ): Promise<PromoCodeUsePageDto> {
    return this.promoCodes.uses(promoCodeId, query);
  }

  @Post('promo-codes')
  @ZodSerializerDto(AdminPromoCodeDto)
  @ApiCreatedResponse({ type: AdminPromoCodeDto })
  createPromoCode(
    @CurrentUser() { userId }: CurrentUserData,
    @Body() body: CreatePromoCodeDto,
  ): Promise<AdminPromoCodeDto> {
    return this.promoCodes.create(userId, body);
  }

  @Put('promo-codes/:promoCodeId')
  @ZodSerializerDto(AdminPromoCodeDto)
  @ApiOkResponse({ type: AdminPromoCodeDto })
  changePromoCode(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { promoCodeId }: PromoCodeParamsDto,
    @Body() body: UpdatePromoCodeDto,
  ): Promise<AdminPromoCodeDto> {
    return this.promoCodes.update(userId, promoCodeId, body);
  }

  @Delete('promo-codes/:promoCodeId')
  @HttpCode(204)
  @ApiNoContentResponse()
  removePromoCode(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { promoCodeId }: PromoCodeParamsDto,
  ): Promise<void> {
    return this.promoCodes.remove(userId, promoCodeId);
  }

  @Get('loyalty-rewards')
  @ZodSerializerDto(AdminRewardListDto)
  @ApiOkResponse({ type: AdminRewardListDto })
  listRewards(): Promise<AdminRewardListDto> {
    return this.rewards.list();
  }

  @Post('loyalty-rewards')
  @ZodSerializerDto(AdminRewardDto)
  @ApiCreatedResponse({ type: AdminRewardDto })
  createReward(
    @CurrentUser() { userId }: CurrentUserData,
    @Body() body: SaveRewardDto,
  ): Promise<AdminRewardDto> {
    return this.rewards.create(userId, body);
  }

  @Put('loyalty-rewards/:rewardId')
  @ZodSerializerDto(AdminRewardDto)
  @ApiOkResponse({ type: AdminRewardDto })
  changeReward(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { rewardId }: AdminRewardParamsDto,
    @Body() body: SaveRewardDto,
  ): Promise<AdminRewardDto> {
    return this.rewards.update(userId, rewardId, body);
  }

  @Delete('loyalty-rewards/:rewardId')
  @HttpCode(204)
  @ApiNoContentResponse()
  removeReward(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { rewardId }: AdminRewardParamsDto,
  ): Promise<void> {
    return this.rewards.remove(userId, rewardId);
  }

  @Get('plans')
  @ZodSerializerDto(AdminPlanListDto)
  @ApiOkResponse({ type: AdminPlanListDto })
  listPlans(): Promise<AdminPlanListDto> {
    return this.plans.list();
  }

  // Prices and limits concern everyone, so only a super administrator touches them, like settings.
  @Roles('super_admin')
  @Post('plans')
  @ZodSerializerDto(AdminPlanDto)
  @ApiCreatedResponse({ type: AdminPlanDto })
  createPlan(
    @CurrentUser() { userId }: CurrentUserData,
    @Body() body: CreatePlanDto,
  ): Promise<AdminPlanDto> {
    return this.plans.create(userId, body);
  }

  @Roles('super_admin')
  @Put('plans/:planId')
  @ZodSerializerDto(AdminPlanDto)
  @ApiOkResponse({ type: AdminPlanDto })
  changePlan(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { planId }: PlanParamsDto,
    @Body() body: UpdatePlanDto,
  ): Promise<AdminPlanDto> {
    return this.plans.update(userId, planId, body);
  }

  @Roles('super_admin')
  @Delete('plans/:planId')
  @HttpCode(204)
  @ApiNoContentResponse()
  removePlan(
    @CurrentUser() { userId }: CurrentUserData,
    @Param() { planId }: PlanParamsDto,
  ): Promise<void> {
    return this.plans.remove(userId, planId);
  }
}
