import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DB, type Db } from '../db/db.module.js';
import { clientHomes, places } from '../db/schema/index.js';
import type { HomeDto } from './home.contracts.js';
import type { PlaceInput } from './place.contracts.js';
import { placeColumns } from './place.queries.js';
import { PlaceService } from './place.service.js';

// Every method works on the caller's own home, so there is no other owner to check.
@Injectable()
export class HomeService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly placeService: PlaceService,
  ) {}

  async of(userId: string): Promise<HomeDto> {
    const [place] = await this.db
      .select(placeColumns)
      .from(clientHomes)
      .innerJoin(places, eq(places.id, clientHomes.placeId))
      .where(eq(clientHomes.userId, userId));
    return { place: place ?? null };
  }

  // The previous place stays: past bookings happened there.
  async save(userId: string, input: PlaceInput): Promise<HomeDto> {
    await this.db.transaction(async (tx) => {
      const placeId = await this.placeService.findOrCreate(tx, input);
      await tx
        .insert(clientHomes)
        .values({ userId, placeId })
        .onConflictDoUpdate({ target: clientHomes.userId, set: { placeId } });
    });
    return this.of(userId);
  }
}
