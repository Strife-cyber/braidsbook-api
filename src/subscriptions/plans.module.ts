import { Module } from '@nestjs/common';
import { ProfessionalsModule } from '../professionals/professionals.module.js';
import { PlanController } from './plan.controller.js';
import { PlanCatalogueService } from './plan-catalogue.service.js';
import { PlanUsageService } from './plan-usage.service.js';
import { SubscriptionsModule } from './subscriptions.module.js';

// Apart from `SubscriptionsModule`, which `ProfessionalsModule` needs to enforce the limits.
@Module({
  imports: [SubscriptionsModule, ProfessionalsModule],
  controllers: [PlanController],
  providers: [PlanCatalogueService, PlanUsageService],
})
export class PlansModule {}
