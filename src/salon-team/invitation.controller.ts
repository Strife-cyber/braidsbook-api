import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { createZodDto, ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { paginationQuerySchema } from '../common/pagination/pagination.js';
import { SalonParamsDto } from '../professionals/salon.contracts.js';
import {
  InviteDto,
  ReceivedInvitationPageDto,
  SentInvitationDto,
  SentInvitationPageDto,
} from './invitation.contracts.js';
import { InvitationService } from './invitation.service.js';
import { TeamMemberParamsDto } from './salon-team.contracts.js';

class PageQueryDto extends createZodDto(paginationQuerySchema) {}

@ApiTags('salon invitations')
@Controller()
export class InvitationController {
  constructor(private readonly invitations: InvitationService) {}

  @Roles('salon_owner')
  @Post('salons/:salonId/invitations')
  @ZodSerializerDto(SentInvitationDto)
  @ApiCreatedResponse({ type: SentInvitationDto })
  invite(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonParamsDto,
    @Body() { hairdresserId }: InviteDto,
  ): Promise<SentInvitationDto> {
    return this.invitations.invite(user.userId, { salonId, hairdresserId });
  }

  @Roles('salon_owner')
  @Get('salons/:salonId/invitations')
  @ZodSerializerDto(SentInvitationPageDto)
  @ApiOkResponse({ type: SentInvitationPageDto })
  sent(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonParamsDto,
    @Query() page: PageQueryDto,
  ): Promise<SentInvitationPageDto> {
    return this.invitations.sent(user.userId, salonId, page);
  }

  @Roles('salon_owner')
  @Delete('salons/:salonId/invitations/:hairdresserId')
  @HttpCode(204)
  @ApiNoContentResponse()
  withdraw(
    @CurrentUser() user: CurrentUserData,
    @Param() target: TeamMemberParamsDto,
  ): Promise<void> {
    return this.invitations.withdraw(user.userId, target);
  }

  @Roles('hairdresser')
  @Get('me/salon-invitations')
  @ZodSerializerDto(ReceivedInvitationPageDto)
  @ApiOkResponse({ type: ReceivedInvitationPageDto })
  received(
    @CurrentUser() user: CurrentUserData,
    @Query() page: PageQueryDto,
  ): Promise<ReceivedInvitationPageDto> {
    return this.invitations.received(user.userId, page);
  }

  @Roles('hairdresser')
  @Post('me/salon-invitations/:salonId/accept')
  @HttpCode(204)
  @ApiNoContentResponse()
  accept(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonParamsDto,
  ): Promise<void> {
    return this.invitations.accept({ salonId, hairdresserId: user.userId });
  }

  @Roles('hairdresser')
  @Post('me/salon-invitations/:salonId/decline')
  @HttpCode(204)
  @ApiNoContentResponse()
  decline(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonParamsDto,
  ): Promise<void> {
    return this.invitations.decline({ salonId, hairdresserId: user.userId });
  }
}
