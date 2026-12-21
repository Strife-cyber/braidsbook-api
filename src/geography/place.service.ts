import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import tzLookup from 'tz-lookup';
import { uuidv7 } from 'uuidv7';
import { AppError } from '../common/errors/app-error.js';
import { countries, places } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import type { PlaceInput } from './place.contracts.js';

@Injectable()
export class PlaceService {
  // Returns the place id; a known Google place id is reused instead of duplicated.
  async findOrCreate(tx: Tx, input: PlaceInput): Promise<string> {
    await this.requireCountry(tx, input.countryCode);
    if (input.googlePlaceId) {
      const [known] = await tx
        .select({ id: places.id })
        .from(places)
        .where(eq(places.googlePlaceId, input.googlePlaceId));
      if (known) return known.id;
    }
    const id = uuidv7();
    await tx.insert(places).values({
      id,
      googlePlaceId: input.googlePlaceId ?? null,
      label: input.label,
      location: sql`ST_SetSRID(ST_MakePoint(${input.longitude}, ${input.latitude}), 4326)::geography`,
      countryCode: input.countryCode,
      timezone: tzLookup(input.latitude, input.longitude),
    });
    return id;
  }

  async requireCountry(tx: Tx, code: string): Promise<{ currencyCode: string }> {
    const [country] = await tx
      .select({ currencyCode: countries.currencyCode })
      .from(countries)
      .where(eq(countries.code, code));
    if (!country) throw new AppError('registration.country_unsupported');
    return country;
  }
}
