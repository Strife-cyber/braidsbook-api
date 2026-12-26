import { and, asc, countDistinct, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Db } from '../db/db.module.js';
import {
  countries,
  files,
  hairdresserFavorites,
  hairdressers,
  hairstyles,
  places,
  reservations,
  reviews,
  salonMembers,
  salons,
  userProfiles,
  users,
} from '../db/schema/index.js';
import { distanceKm, placeFilters } from '../geography/place.queries.js';
import {
  hairdresserRating,
  hasHours,
  isActiveUser,
  offeredServices,
  worksSomewhere,
} from '../professionals/hairdresser.queries.js';
import { pairKey } from './style-scoring.js';

export type Area = {
  latitude?: number | undefined;
  longitude?: number | undefined;
  radiusKm: number;
  countryCode?: string | undefined;
};

// The nearest ones are kept: a whole country must not fill the memory.
const MAX_OFFERS = 2000;
// Fewer shared clients is chance, and would tell what one person booked.
const MIN_SHARED_CLIENTS = 2;

// Every official hairstyle that can be booked in the area, once per hairdresser who offers it.
export function offersIn(db: Db, area: Area, now: Date) {
  const offered = offeredServices(db);
  const distance = distanceKm(area);
  return db
    .select({
      serviceId: offered.id,
      hairstyleId: offered.hairstyleId,
      hairstyleName: hairstyles.name,
      hairstyleType: hairstyles.type,
      price: offered.price,
      durationMinutes: offered.durationMinutes,
      hairdresserId: hairdressers.userId,
      firstName: userProfiles.firstName,
      lastName: userProfiles.lastName,
      avatarKey: files.storageKey,
      salonId: salons.id,
      salonName: salons.name,
      countryCode: places.countryCode,
      currency: countries.currencyCode,
      distanceKm: distance,
      ratingAverage: hairdresserRating.average,
      ratingCount: hairdresserRating.count,
    })
    .from(offered)
    .innerJoin(
      hairstyles,
      and(eq(hairstyles.id, offered.hairstyleId), eq(hairstyles.isOfficial, true)),
    )
    .innerJoin(hairdressers, eq(hairdressers.userId, offered.hairdresserId))
    .innerJoin(users, eq(users.id, hairdressers.userId))
    .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
    .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
    .leftJoin(
      salonMembers,
      and(eq(salonMembers.hairdresserId, users.id), eq(salonMembers.status, 'active')),
    )
    .leftJoin(salons, and(eq(salons.id, salonMembers.salonId), eq(salons.status, 'active')))
    .innerJoin(places, eq(places.id, sql`coalesce(${salons.placeId}, ${hairdressers.placeId})`))
    .innerJoin(countries, eq(countries.code, places.countryCode))
    .where(
      and(
        isActiveUser(now),
        worksSomewhere,
        hasHours(now.toISOString().slice(0, 10)),
        ...placeFilters(area),
      ),
    )
    .orderBy(asc(distance), asc(offered.id))
    .limit(MAX_OFFERS);
}

// What the client chose, even when it is still to come. Refused and cancelled bookings are left out.
export function bookingsOf(db: Db, clientId: string) {
  return db
    .select({
      hairstyleId: reservations.hairstyleId,
      hairstyleName: hairstyles.name,
      hairstyleType: hairstyles.type,
      hairdresserId: reservations.hairdresserId,
      price: reservations.price,
      countryCode: places.countryCode,
      startsAt: reservations.startsAt,
      rating: reviews.rating,
    })
    .from(reservations)
    .innerJoin(hairstyles, eq(hairstyles.id, reservations.hairstyleId))
    .innerJoin(places, eq(places.id, reservations.placeId))
    .leftJoin(reviews, eq(reviews.reservationId, reservations.id))
    .where(
      and(
        eq(reservations.clientId, clientId),
        inArray(reservations.status, ['pending', 'accepted', 'rescheduling', 'completed']),
      ),
    )
    .orderBy(desc(reservations.startsAt), desc(reservations.id))
    .limit(100);
}

export async function favoritesOf(db: Db, clientId: string): Promise<Set<string>> {
  const rows = await db
    .select({ id: hairdresserFavorites.hairdresserId })
    .from(hairdresserFavorites)
    .where(eq(hairdresserFavorites.userId, clientId));
  return new Set(rows.map(({ id }) => id));
}

const doneByOthers = (clientId: string) =>
  and(eq(reservations.status, 'completed'), ne(reservations.clientId, clientId));

// How many other clients had each hairstyle done by these hairdressers.
export async function popularityWith(db: Db, clientId: string, hairdresserIds: string[]) {
  if (hairdresserIds.length === 0) return new Map<string, number>();
  const rows = await db
    .select({
      hairstyleId: reservations.hairstyleId,
      clients: countDistinct(reservations.clientId),
    })
    .from(reservations)
    .where(and(doneByOthers(clientId), inArray(reservations.hairdresserId, hairdresserIds)))
    .groupBy(reservations.hairstyleId);
  return new Map(rows.map((row) => [row.hairstyleId, row.clients]));
}

// Between 0 and 1: how often the other clients who had one of `hairstyleIds` also had another one.
export async function relatedTo(db: Db, clientId: string, hairstyleIds: string[]) {
  const related = new Map<string, number>();
  if (hairstyleIds.length === 0) return related;
  const had = (name: string) =>
    db
      .selectDistinct({ clientId: reservations.clientId, hairstyleId: reservations.hairstyleId })
      .from(reservations)
      .where(doneByOthers(clientId))
      .as(name);
  const [mine, other] = [had('mine'), had('other')];
  const shared = countDistinct(mine.clientId);
  const [pairs, totals] = await Promise.all([
    db
      .select({ from: mine.hairstyleId, to: other.hairstyleId, shared })
      .from(mine)
      .innerJoin(
        other,
        and(eq(other.clientId, mine.clientId), ne(other.hairstyleId, mine.hairstyleId)),
      )
      .where(inArray(mine.hairstyleId, hairstyleIds))
      .groupBy(mine.hairstyleId, other.hairstyleId)
      .having(sql`${shared} >= ${MIN_SHARED_CLIENTS}`),
    db
      .select({ id: reservations.hairstyleId, clients: countDistinct(reservations.clientId) })
      .from(reservations)
      .where(doneByOthers(clientId))
      .groupBy(reservations.hairstyleId),
  ]);
  const clients = new Map(totals.map((row) => [row.id, row.clients]));
  for (const { from, to, shared: both } of pairs) {
    const size = Math.sqrt((clients.get(from) ?? 0) * (clients.get(to) ?? 0));
    // The 2 keeps a handful of clients from looking like a strong link.
    related.set(pairKey(from, to), both / (size + 2));
  }
  return related;
}
