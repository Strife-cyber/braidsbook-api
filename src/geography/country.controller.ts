import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';
import { Public } from '../auth/auth.decorators.js';
import { CountryListDto } from './country.contracts.js';
import { CountryService } from './country.service.js';

@Public()
@ApiTags('geography')
@Controller('countries')
export class CountryController {
  constructor(private readonly countries: CountryService) {}

  @Get()
  @ZodSerializerDto(CountryListDto)
  @ApiOkResponse({ type: CountryListDto })
  list(): Promise<CountryListDto> {
    return this.countries.list();
  }
}
