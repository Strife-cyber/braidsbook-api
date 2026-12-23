import { Controller, Get, Param } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Public, Roles } from '../auth/auth.decorators.js';
import { ReferralCodeDto, ReferralCodeParamsDto, ReferralDto } from './referral.contracts.js';
import { ReferralService } from './referral.service.js';

@ApiTags('referrals')
@Controller()
export class ReferralController {
  constructor(private readonly referrals: ReferralService) {}

  @Roles('client')
  @Get('me/referral')
  @ZodSerializerDto(ReferralDto)
  @ApiOkResponse({ type: ReferralDto })
  read(@CurrentUser() user: CurrentUserData): Promise<ReferralDto> {
    return this.referrals.read(user.userId);
  }

  // Asked before registering, so it says nothing about the sponsor.
  @Public()
  @Get('referral-codes/:code')
  @ZodSerializerDto(ReferralCodeDto)
  @ApiOkResponse({ type: ReferralCodeDto })
  async verify(@Param() params: ReferralCodeParamsDto): Promise<ReferralCodeDto> {
    return { isValid: await this.referrals.isValid(params.code) };
  }
}
