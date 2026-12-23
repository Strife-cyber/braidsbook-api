import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Public } from '../auth/auth.decorators.js';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import {
  PasswordResetConfirmDto,
  PasswordResetRequestDto,
  VerificationStatusDto,
  VerifyEmailDto,
} from './account-codes.contracts.js';
import { EmailVerificationService } from './email-verification.service.js';
import { PasswordResetService } from './password-reset.service.js';

@ApiTags('auth')
@Controller('auth')
export class AccountCodesController {
  constructor(
    private readonly verification: EmailVerificationService,
    private readonly reset: PasswordResetService,
  ) {}

  @Get('me/verification')
  @ZodSerializerDto(VerificationStatusDto)
  @ApiOkResponse({ type: VerificationStatusDto })
  verificationStatus(@CurrentUser() user: CurrentUserData): Promise<VerificationStatusDto> {
    return this.verification.status(user.userId);
  }

  @Post('email-verification/request')
  @RateLimit('verification_code')
  @HttpCode(204)
  @ApiNoContentResponse()
  requestVerification(@CurrentUser() user: CurrentUserData): Promise<void> {
    return this.verification.request(user.userId);
  }

  @Post('email-verification/verify')
  @RateLimit('verification_code')
  @HttpCode(204)
  @ApiNoContentResponse()
  verifyEmail(@CurrentUser() user: CurrentUserData, @Body() body: VerifyEmailDto): Promise<void> {
    return this.verification.verify(user.userId, body.code);
  }

  @Public()
  @Post('password-reset/request')
  @RateLimit('password_reset')
  @HttpCode(204)
  @ApiNoContentResponse()
  requestPasswordReset(@Body() body: PasswordResetRequestDto): Promise<void> {
    return this.reset.request(body.email);
  }

  @Public()
  @Post('password-reset/confirm')
  @RateLimit('password_reset')
  @HttpCode(204)
  @ApiNoContentResponse()
  confirmPasswordReset(@Body() body: PasswordResetConfirmDto): Promise<void> {
    return this.reset.confirm(body.email, body.code, body.newPassword);
  }
}
