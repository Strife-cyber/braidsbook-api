import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, type SQL, sql } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { DB, type Db } from '../db/db.module.js';
import { cities, cityIntros, files } from '../db/schema/index.js';
import { HairdresserService } from '../professionals/hairdresser.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { type CityDto, type CityListDto, minCityHairdressers } from './city.contracts.js';

@Injectable()
export class CityService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly fileUrls: FileUrls,
    private readonly hairdressers: HairdresserService,
    private readonly settings: SettingsService,
  ) {}

  // Published and with enough hairdressers, by name. One that empties disappears by itself.
  async list(countryCode?: string): Promise<CityListDto> {
    const min = await this.settings.get(minCityHairdressers);
    const rows = await this.read(
      and(
        eq(cities.published, true),
        countryCode ? eq(cities.countryCode, countryCode) : undefined,
      ),
    );
    return rows.filter((city) => city.hairdressers >= min);
  }

  async one(slug: string): Promise<CityDto> {
    const min = await this.settings.get(minCityHairdressers);
    const [city] = await this.read(and(eq(cities.published, true), eq(cities.slug, slug)));
    if (!city || city.hairdressers < min) throw new AppError('common.not_found');
    const { fr, en } = city.intros;
    return { ...city, intros: { fr: fr ?? '', en: en ?? '' } };
  }

  // Also those not published: callers check first who may see them.
  async read(where?: SQL) {
    const rows = await this.db
      .select({
        id: cities.id,
        slug: cities.slug,
        name: cities.name,
        region: cities.region,
        countryCode: cities.countryCode,
        latitude: sql<number>`ST_Y(${cities.location}::geometry)`,
        longitude: sql<number>`ST_X(${cities.location}::geometry)`,
        radiusKm: cities.radiusKm,
        published: cities.published,
        imageFileId: files.id,
        imageKey: files.storageKey,
      })
      .from(cities)
      .leftJoin(files, eq(files.id, cities.heroFileId))
      .where(where)
      .orderBy(asc(cities.name), asc(cities.id));
    if (rows.length === 0) return [];
    const [texts, counts] = await Promise.all([
      this.db
        .select()
        .from(cityIntros)
        .where(
          inArray(
            cityIntros.cityId,
            rows.map((row) => row.id),
          ),
        ),
      Promise.all(rows.map((row) => this.hairdressers.countAround(row))),
    ]);
    return rows.map(({ imageKey, ...row }, index) => {
      const intro = (language: 'fr' | 'en') =>
        texts.find((text) => text.cityId === row.id && text.language === language)?.body ?? null;
      return {
        ...row,
        imageUrl: imageKey && this.fileUrls.publicUrl(imageKey),
        hairdressers: counts[index] ?? 0,
        intros: { fr: intro('fr'), en: intro('en') },
      };
    });
  }
}
