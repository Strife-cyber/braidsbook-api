import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { CurrentUser, type CurrentUserData, Roles } from '../auth/auth.decorators.js';
import { DB, type Db } from '../db/db.module.js';
import { DiscountService } from './discount.service.js';
import { CheckPromoCodeDto, PromoCodeCheckDto } from './promo-code.contracts.js';

@Roles('client')
@ApiTags('promo codes')
@Controller('promo-codes')
export class PromoCodeController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly discounts: DiscountService,
  ) {}

  // The same rules as when booking, without using the code. The booking checks it again.
  @Post('validate')
  @HttpCode(200)
  @ZodSerializerDto(PromoCodeCheckDto)
  @ApiOkResponse({ type: PromoCodeCheckDto })
  async validate(
    @CurrentUser() user: CurrentUserData,
    @Body() { promoCode, total, salonId }: CheckPromoCodeDto,
  ): Promise<PromoCodeCheckDto> {
    const found = await this.db.transaction((tx) =>
      this.discounts.find(tx, {
        clientId: user.userId,
        salonId: salonId ?? null,
        total: total.amount,
        currency: total.currency,
        promoCode,
      }),
    );
    const discount = found?.amount ?? 0;
    return {
      discount: { ...total, amount: discount },
      total: { ...total, amount: total.amount - discount },
    };
  }
}
