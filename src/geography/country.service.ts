import { Inject, Injectable } from '@nestjs/common';
import { asc } from 'drizzle-orm';
import { DB, type Db } from '../db/db.module.js';
import { countries } from '../db/schema/index.js';
import { type CountryListDto, countryListSchema } from './country.contracts.js';

@Injectable()
export class CountryService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(): Promise<CountryListDto> {
    const rows = await this.db
      .select({
        code: countries.code,
        dialCode: countries.dialCode,
        currency: countries.currencyCode,
      })
      .from(countries)
      .orderBy(asc(countries.code));
    return countryListSchema.parse(rows);
  }
}
