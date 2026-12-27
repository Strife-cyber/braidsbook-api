import {
  and,
  asc,
  countDistinct,
  desc,
  eq,
  inArray,
  isNull,
  ne,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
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
  isActiveUser,
  offeredServices,
  worksSomewhere,
} from '../professionals/hairdresser.queries.js';
import { isBadRating, pairKey } from './style-scoring.js';

export type Area = {
  latitude?: number | undefined;
  longitude?: number | undefined;
  radiusKm: number;
  countryCode?: string | undefined;
};

// A whole country must not fill the memory.
const OFFER_BATCH = 2000;
// Fewer shared clients is chance, and would tell what one person booked.
const MIN_SHARED_CLIENTS = 2;

const owner = alias(users, 'owner');

type OfferSearch = {
  area: Area;
  now: Date;
  // Hairdressers the client must not see.
  hidden: string[];
};
type OfferKey = { serviceId: string; hairdresserId: string };
export type OfferRow = Awaited<ReturnType<typeof offersAfter>>[number];

// Every official hairstyle offered in the area, once per hairdresser who offers it. Says nothing
// about working hours.
export async function* offersIn(db: Db, search: OfferSearch, size = OFFER_BATCH) {
  let last: OfferKey | undefined;
  do {
    const batch = await offersAfter(db, search, last, size);
    yield batch;
    last = batch.length === size ? batch.at(-1) : undefined;
  } while (last);
}

function offersAfter(db: Db, search: OfferSearch, last: OfferKey | undefined, size: number) {
  const { area, now, hidden } = search;
  const offered = offeredServices(db);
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
      calendarId: hairdressers.calendarId,
      salonId: salons.id,
      salonName: salons.name,
      salonCalendarId: salons.calendarId,
      countryCode: places.countryCode,
      timezone: places.timezone,
      currency: countries.currencyCode,
      distanceKm: distanceKm(area),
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
    .leftJoin(owner, eq(owner.id, salons.ownerId))
    .innerJoin(places, eq(places.id, sql`coalesce(${salons.placeId}, ${hairdressers.placeId})`))
    .innerJoin(countries, eq(countries.code, places.countryCode))
    .where(
      and(
        isActiveUser(now),
        worksSomewhere,
        // The page of a salon is hidden with its owner.
        or(isNull(salons.id), isActiveUser(now, owner)),
        notInArray(hairdressers.userId, hidden),
        last &&
          sql`(${offered.id}, ${hairdressers.userId}) > (${last.serviceId}, ${last.hairdresserId})`,
        ...placeFilters(area),
      ),
    )
    .orderBy(asc(offered.id), asc(hairdressers.userId))
    .limit(size);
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

// The latest rating decides: a client who came back happy sees the hairdresser again.
export async function dislikedBy(db: Db, clientId: string): Promise<string[]> {
  const latest = await db
    .selectDistinctOn([reservations.hairdresserId], {
      hairdresserId: reservations.hairdresserId,
      rating: reviews.rating,
    })
    .from(reviews)
    .innerJoin(reservations, eq(reservations.id, reviews.reservationId))
    .where(eq(reservations.clientId, clientId))
    .orderBy(reservations.hairdresserId, desc(reservations.startsAt), desc(reservations.id));
  return latest.flatMap((row) => (isBadRating(row.rating) ? [row.hairdresserId] : []));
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
    .where(
      and(
        doneByOthers(clientId),
        // One parameter: a whole country has more hairdressers than a query may have parameters.
        sql`${reservations.hairdresserId} = ANY(${`{${hairdresserIds.join(',')}}`}::uuid[])`,
      ),
    )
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
