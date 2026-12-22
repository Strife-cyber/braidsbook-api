import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Public, Roles } from '../auth/auth.decorators.js';
import { PlanListDto, PlanUsageDto } from './plan.contracts.js';
import { PlanCatalogueService } from './plan-catalogue.service.js';
import { PlanUsageService } from './plan-usage.service.js';

@ApiTags('subscriptions')
@Controller('subscriptions')
export class PlanController {
  constructor(
    private readonly catalogue: PlanCatalogueService,
    private readonly usage: PlanUsageService,
  ) {}

  @Public()
  @Get('plans')
  @ZodSerializerDto(PlanListDto)
  @ApiOkResponse({ type: PlanListDto })
  plans(): Promise<PlanListDto> {
    return this.catalogue.list();
  }

  @Roles('hairdresser', 'salon_owner')
  @Get('plan-limits')
  @ZodSerializerDto(PlanUsageDto)
  @ApiOkResponse({ type: PlanUsageDto })
  limits(@CurrentUser() user: CurrentUserData): Promise<PlanUsageDto> {
    return this.usage.of(user);
  }
}
