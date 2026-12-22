import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { HairstyleService } from '../catalogue/hairstyle.service.js';
import { Clock } from '../common/clock/clock.js';
import { FileUrls } from '../common/files/file-urls.js';
import type { Currency } from '../common/money/money.js';
import { DB, type Db } from '../db/db.module.js';
import {
  files,
  hairdressers,
  hairstyles,
  salonMembers,
  salonServiceHairdressers,
  salonServices,
  userProfiles,
  users,
} from '../db/schema/index.js';
import { hairdresserRating, isActiveUser } from './hairdresser.queries.js';
import type { SalonHairdresser, SalonServiceItem } from './salon.contracts.js';

type SalonOffer = Omit<SalonServiceItem, 'hairdressers'>;

// What a salon offers and who works there. Callers check first that the salon is visible.
@Injectable()
export class SalonCatalogueService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly clock: Clock,
    private readonly fileUrls: FileUrls,
    private readonly hairstyles: HairstyleService,
  ) {}

  // Services by salon at the salon's default price, sorted by name.
  async servicesOf(
    currencies: Map<string, Currency>,
    hairstyleId?: string,
  ): Promise<Map<string, SalonOffer[]>> {
    const result = new Map<string, SalonOffer[]>();
    if (currencies.size === 0) return result;
    const rows = await this.db
      .select({
        id: salonServices.id,
        salonId: salonServices.salonId,
        hairstyleId: salonServices.hairstyleId,
        price: salonServices.price,
        durationMinutes: salonServices.durationMinutes,
        name: hairstyles.name,
        description: hairstyles.description,
      })
      .from(salonServices)
      .innerJoin(hairstyles, eq(hairstyles.id, salonServices.hairstyleId))
      .where(
        and(
          inArray(salonServices.salonId, [...currencies.keys()]),
          hairstyleId ? eq(salonServices.hairstyleId, hairstyleId) : undefined,
        ),
      )
      .orderBy(asc(hairstyles.name), asc(salonServices.id));
    const images = await this.hairstyles.imagesOf([...new Set(rows.map((r) => r.hairstyleId))]);
    for (const { salonId, price, ...row } of rows) {
      const currency = currencies.get(salonId);
      if (!currency) continue;
      const list = result.get(salonId) ?? [];
      list.push({
        ...row,
        price: { amount: price, currency },
        images: images.get(row.hairstyleId) ?? [],
      });
      result.set(salonId, list);
    }
    return result;
  }

  async servicesWithStaff(salonId: string, currency: Currency): Promise<SalonServiceItem[]> {
    const services = (await this.servicesOf(new Map([[salonId, currency]]))).get(salonId) ?? [];
    const staff = await this.db
      .select({
        serviceId: salonServiceHairdressers.serviceId,
        id: users.id,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
        avatarKey: files.storageKey,
        price: salonServiceHairdressers.price,
        durationMinutes: salonServiceHairdressers.durationMinutes,
      })
      .from(salonServiceHairdressers)
      .innerJoin(salonServices, eq(salonServices.id, salonServiceHairdressers.serviceId))
      .innerJoin(users, eq(users.id, salonServiceHairdressers.hairdresserId))
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .innerJoin(salonMembers, eq(salonMembers.hairdresserId, users.id))
      .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
      .where(and(eq(salonServices.salonId, salonId), this.activeMemberOf(salonId)))
      .orderBy(asc(userProfiles.firstName), asc(users.id));
    return services.map((service) => ({
      ...service,
      hairdressers: staff
        .filter((person) => person.serviceId === service.id)
        .map(({ serviceId: _, avatarKey, price, ...person }) => ({
          ...person,
          avatarUrl: this.avatarUrl(avatarKey),
          price: { amount: price, currency },
        })),
    }));
  }

  async team(salonId: string, services: SalonServiceItem[]): Promise<SalonHairdresser[]> {
    const rows = await this.db
      .select({
        id: users.id,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
        avatarKey: files.storageKey,
        average: hairdresserRating.average,
        count: hairdresserRating.count,
      })
      .from(salonMembers)
      .innerJoin(hairdressers, eq(hairdressers.userId, salonMembers.hairdresserId))
      .innerJoin(users, eq(users.id, hairdressers.userId))
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
      .where(this.activeMemberOf(salonId))
      .orderBy(asc(userProfiles.firstName), asc(users.id));
    return rows.map(({ avatarKey, average, count, ...person }) => ({
      ...person,
      avatarUrl: this.avatarUrl(avatarKey),
      rating: { average, count },
      specialties: services
        .filter((service) => service.hairdressers.some((worker) => worker.id === person.id))
        .map((service) => service.name),
    }));
  }

  private activeMemberOf(salonId: string) {
    return and(
      eq(salonMembers.salonId, salonId),
      eq(salonMembers.status, 'active'),
      isActiveUser(this.clock.now()),
    );
  }

  private avatarUrl(key: string | null): string | null {
    return key ? this.fileUrls.publicUrl(key) : null;
  }
}
