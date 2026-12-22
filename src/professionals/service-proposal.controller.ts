import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { SalonParamsDto } from './salon.contracts.js';
import { ManagedServiceDto } from './salon-service.contracts.js';
import {
  ApproveProposalDto,
  ListProposalsDto,
  ProposalParamsDto,
  ProposeServiceDto,
  RejectProposalDto,
  ServiceProposalDto,
  ServiceProposalPageDto,
} from './service-proposal.contracts.js';
import { ServiceProposalService } from './service-proposal.service.js';
import { ServiceProposalReader } from './service-proposal-reader.service.js';

@ApiTags('service proposals')
@Controller('salons/:salonId/service-proposals')
export class ServiceProposalController {
  constructor(
    private readonly reader: ServiceProposalReader,
    private readonly proposals: ServiceProposalService,
  ) {}

  @Roles('hairdresser', 'salon_owner')
  @Get()
  @ZodSerializerDto(ServiceProposalPageDto)
  @ApiOkResponse({ type: ServiceProposalPageDto })
  list(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonParamsDto,
    @Query() query: ListProposalsDto,
  ): Promise<ServiceProposalPageDto> {
    return this.reader.list(user.userId, salonId, query);
  }

  @Roles('hairdresser')
  @Post()
  @ZodSerializerDto(ServiceProposalDto)
  @ApiCreatedResponse({ type: ServiceProposalDto })
  propose(
    @CurrentUser() user: CurrentUserData,
    @Param() { salonId }: SalonParamsDto,
    @Body() input: ProposeServiceDto,
  ): Promise<ServiceProposalDto> {
    return this.proposals.propose(user.userId, salonId, input);
  }

  @Roles('hairdresser')
  @Delete(':proposalId')
  @HttpCode(204)
  @ApiNoContentResponse()
  withdraw(
    @CurrentUser() user: CurrentUserData,
    @Param() target: ProposalParamsDto,
  ): Promise<void> {
    return this.proposals.withdraw(user.userId, target);
  }

  // Answers the service as it is now.
  @Roles('salon_owner')
  @Post(':proposalId/approve')
  @HttpCode(200)
  @ZodSerializerDto(ManagedServiceDto)
  @ApiOkResponse({ type: ManagedServiceDto })
  approve(
    @CurrentUser() user: CurrentUserData,
    @Param() target: ProposalParamsDto,
    @Body() input: ApproveProposalDto,
  ): Promise<ManagedServiceDto> {
    return this.proposals.approve(user.userId, target, input);
  }

  @Roles('salon_owner')
  @Post(':proposalId/reject')
  @HttpCode(204)
  @ApiNoContentResponse()
  reject(
    @CurrentUser() user: CurrentUserData,
    @Param() target: ProposalParamsDto,
    @Body() { reason }: RejectProposalDto,
  ): Promise<void> {
    return this.proposals.reject(user.userId, target, reason);
  }
}
