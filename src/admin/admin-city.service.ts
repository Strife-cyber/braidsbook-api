import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { AppError } from '../common/errors/app-error.js';
import { DB, type Db } from '../db/db.module.js';
import { isDbError, UNIQUE_VIOLATION } from '../db/errors.js';
import { cities, cityIntros } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';
import { FileService } from '../files/file.service.js';
import { PlaceService } from '../geography/place.service.js';
import { CityService } from '../website/city.service.js';
import type { AdminCityDto, SaveCityDto } from './admin-website.contracts.js';
import { AuditService } from './audit.service.js';

@Injectable()
export class AdminCityService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly cityService: CityService,
    private readonly places: PlaceService,
    private readonly files: FileService,
    private readonly audit: AuditService,
  ) {}

  // By name, also those not published or with too few hairdressers.
  list(): Promise<AdminCityDto[]> {
    return this.cityService.read();
  }

  async create(actorId: string, input: SaveCityDto): Promise<AdminCityDto> {
    const id = uuidv7();
    await this.save(async (tx) => {
      const values = await this.columns(tx, actorId, input, null);
      await tx.insert(cities).values({ id, ...values });
      await this.setIntros(tx, id, input);
      await this.record(tx, actorId, id, 'created', input);
    });
    return this.one(id);
  }

  async update(actorId: string, id: string, input: SaveCityDto): Promise<AdminCityDto> {
    await this.save(async (tx) => {
      const { heroFileId } = await this.lock(tx, id);
      const values = await this.columns(tx, actorId, input, heroFileId);
      await tx.update(cities).set(values).where(eq(cities.id, id));
      await tx.delete(cityIntros).where(eq(cityIntros.cityId, id));
      await this.setIntros(tx, id, input);
      if (heroFileId && heroFileId !== input.imageFileId) {
        await this.files.release(tx, [heroFileId]);
      }
      await this.record(tx, actorId, id, 'changed', input);
    });
    return this.one(id);
  }

  async remove(actorId: string, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const city = await this.lock(tx, id);
      await tx.delete(cities).where(eq(cities.id, id));
      if (city.heroFileId) await this.files.release(tx, [city.heroFileId]);
      await this.record(tx, actorId, id, 'deleted', city);
    });
  }

  private async one(id: string): Promise<AdminCityDto> {
    const [city] = await this.cityService.read(eq(cities.id, id));
    if (!city) throw new AppError('common.not_found');
    return city;
  }

  private async lock(tx: Tx, id: string) {
    const [city] = await tx
      .select({ slug: cities.slug, heroFileId: cities.heroFileId })
      .from(cities)
      .where(eq(cities.id, id))
      .for('update');
    if (!city) throw new AppError('common.not_found');
    return city;
  }

  // The picture already there may have been sent by another administrator.
  private async columns(tx: Tx, actorId: string, input: SaveCityDto, currentFile: string | null) {
    await this.places.requireCountry(tx, input.countryCode);
    if (input.imageFileId && input.imageFileId !== currentFile) {
      await this.files.requireUploaded(actorId, [input.imageFileId], ['image']);
    }
    const { slug, name, region, countryCode, radiusKm, published } = input;
    const point = sql`ST_SetSRID(ST_MakePoint(${input.longitude}, ${input.latitude}), 4326)::geography`;
    const heroFileId = input.imageFileId;
    return { slug, name, region, countryCode, radiusKm, published, heroFileId, location: point };
  }

  private async setIntros(tx: Tx, cityId: string, { intros }: SaveCityDto): Promise<void> {
    const rows = (['fr', 'en'] as const).flatMap((language) => {
      const body = intros[language];
      return body ? [{ cityId, language, body }] : [];
    });
    if (rows.length > 0) await tx.insert(cityIntros).values(rows);
  }

  private async save(work: (tx: Tx) => Promise<void>): Promise<void> {
    try {
      await this.db.transaction(work);
    } catch (error) {
      if (isDbError(error, UNIQUE_VIOLATION)) throw new AppError('website.slug_taken');
      throw error;
    }
  }

  private record(tx: Tx, actorId: string, id: string, what: string, { slug }: { slug: string }) {
    return this.audit.record(tx, {
      actorId,
      action: `city.${what}`,
      entityType: 'city',
      entityId: id,
      details: { slug },
    });
  }
}
