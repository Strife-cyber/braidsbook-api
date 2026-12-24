import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { Public } from '../auth/auth.decorators.js';
import {
  HairstylePageDto,
  ListHairstylesDto,
  ListUsualPricesDto,
  UsualPriceListDto,
} from './hairstyle.contracts.js';
import { HairstyleService } from './hairstyle.service.js';
import { UsualPriceService } from './usual-price.service.js';

@Public()
@ApiTags('hairstyles')
@Controller('hairstyles')
export class HairstyleController {
  constructor(
    private readonly hairstyles: HairstyleService,
    private readonly prices: UsualPriceService,
  ) {}

  @Get()
  @ZodSerializerDto(HairstylePageDto)
  @ApiOkResponse({ type: HairstylePageDto })
  list(@Query() query: ListHairstylesDto): Promise<HairstylePageDto> {
    return this.hairstyles.listOfficial(query);
  }

  // Fills in the prices of a professional who is signing up.
  @Get('usual-prices')
  @ZodSerializerDto(UsualPriceListDto)
  @ApiOkResponse({ type: UsualPriceListDto })
  listUsualPrices(@Query() query: ListUsualPricesDto): Promise<UsualPriceListDto> {
    return this.prices.list(query.countryCode);
  }
}
