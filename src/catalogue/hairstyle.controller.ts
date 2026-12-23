import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { Public } from '../auth/auth.decorators.js';
import { HairstylePageDto, ListHairstylesDto } from './hairstyle.contracts.js';
import { HairstyleService } from './hairstyle.service.js';

@Public()
@ApiTags('hairstyles')
@Controller('hairstyles')
export class HairstyleController {
  constructor(private readonly hairstyles: HairstyleService) {}

  @Get()
  @ZodSerializerDto(HairstylePageDto)
  @ApiOkResponse({ type: HairstylePageDto })
  list(@Query() query: ListHairstylesDto): Promise<HairstylePageDto> {
    return this.hairstyles.listOfficial(query);
  }
}
