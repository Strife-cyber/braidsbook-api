import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { createZodDto, ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Public, Roles } from '../auth/auth.decorators.js';
import { paginationQuerySchema } from '../common/pagination/pagination.js';
import { AuthResponseDto } from '../identity/login.contracts.js';
import { RegisterTeamMemberDto } from '../identity/registration.contracts.js';
import { SalonParamsDto } from '../professionals/salon.contracts.js';
import { RateLimit } from '../rate-limit/rate-limit.decorator.js';
import {
  EmailInvitationDto,
  EmailInvitationPageDto,
  EmailInvitationParamsDto,
  FoundInvitationDto,
  InvitationCodeDto,
  InviteByEmailDto,
} from './email-invitation.contracts.js';
import { EmailInvitationService } from './email-invitation.service.js';

class PageQueryDto extends createZodDto(paginationQuerySchema) {}

@ApiTags('email invitations')
@Controller()
export class EmailInvitationController {
  constructor(private readonly invitations: EmailInvitationService) {}

  @Roles('salon_owner')
  @RateLimit('team_invitation')
  @Post('salons/:salonId/email-invitations')
  @ZodSerializerDto(EmailInvitationDto)
  @ApiCreatedResponse({ type: EmailInvitationDto })
  invite(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonParamsDto,
    @Body() { email }: InviteByEmailDto,
  ): Promise<EmailInvitationDto> {
    return this.invitations.invite(user.userId, salonId, email);
  }

  @Roles('salon_owner')
  @Get('salons/:salonId/email-invitations')
  @ZodSerializerDto(EmailInvitationPageDto)
  @ApiOkResponse({ type: EmailInvitationPageDto })
  sent(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonParamsDto,
    @Query() page: PageQueryDto,
  ): Promise<EmailInvitationPageDto> {
    return this.invitations.sent(user.userId, salonId, page);
  }

  @Roles('salon_owner')
  @Delete('salons/:salonId/email-invitations/:invitationId')
  @HttpCode(204)
  @ApiNoContentResponse()
  withdraw(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId, invitationId }: EmailInvitationParamsDto,
  ): Promise<void> {
    return this.invitations.withdraw(user.userId, salonId, invitationId);
  }

  // The code stays out of the address, which servers write down.
  @Public()
  @RateLimit('login')
  @Post('email-invitations/find')
  @HttpCode(200)
  @ZodSerializerDto(FoundInvitationDto)
  @ApiOkResponse({ type: FoundInvitationDto })
  findByCode(@Body() { code }: InvitationCodeDto): Promise<FoundInvitationDto> {
    return this.invitations.find(code);
  }

  @Public()
  @RateLimit('register')
  @Post('email-invitations/register')
  @ZodSerializerDto(AuthResponseDto)
  @ApiCreatedResponse({ type: AuthResponseDto })
  register(@Body() body: RegisterTeamMemberDto): Promise<AuthResponseDto> {
    return this.invitations.register(body);
  }

  @Roles('hairdresser')
  @RateLimit('login')
  @Post('email-invitations/accept')
  @HttpCode(204)
  @ApiNoContentResponse()
  accept(@CurrentUser() user: CurrentUserData, @Body() { code }: InvitationCodeDto): Promise<void> {
    return this.invitations.accept(user.userId, code);
  }
}
