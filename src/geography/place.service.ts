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
    const known = await this.findByGoogleId(tx, input.googlePlaceId);
    if (known) return known;
    const values = {
      id: uuidv7(),
      googlePlaceId: input.googlePlaceId ?? null,
      label: input.label,
      location: sql`ST_SetSRID(ST_MakePoint(${input.longitude}, ${input.latitude}), 4326)::geography`,
      countryCode: input.countryCode,
      timezone: tzLookup(input.latitude, input.longitude),
    };
    const [created] = await tx
      .insert(places)
      .values(values)
      .onConflictDoNothing({ target: places.googlePlaceId })
      .returning({ id: places.id });
    // No row means another request saved the same Google place a moment ago.
    const id = created?.id ?? (await this.findByGoogleId(tx, input.googlePlaceId));
    if (!id) throw new Error('The place was neither created nor found');
    return id;
  }

  // Prices are stored without a currency: it is the one of the country, so a workplace cannot move
  // to another currency. Bookings already made keep the place they were made for.
  async move(
    tx: Tx,
    currentPlaceId: string,
    place: PlaceInput,
    refusal: 'salon.currency_change' | 'profile.currency_change',
  ): Promise<string> {
    const current = await this.currencyOf(tx, currentPlaceId);
    const next = await this.findOrCreate(tx, place);
    if ((await this.currencyOf(tx, next)) !== current) throw new AppError(refusal);
    return next;
  }

  // Of the saved place: a known Google place can be in another country than the request says.
  async currencyOf(tx: Tx, placeId: string): Promise<string> {
    const [place] = await tx
      .select({ currency: countries.currencyCode })
      .from(places)
      .innerJoin(countries, eq(countries.code, places.countryCode))
      .where(eq(places.id, placeId));
    if (!place) throw new Error(`Place ${placeId} does not exist`);
    return place.currency;
  }

  private async findByGoogleId(tx: Tx, googlePlaceId?: string): Promise<string | undefined> {
    if (!googlePlaceId) return undefined;
    const [known] = await tx
      .select({ id: places.id })
      .from(places)
      .where(eq(places.googlePlaceId, googlePlaceId));
    return known?.id;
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
