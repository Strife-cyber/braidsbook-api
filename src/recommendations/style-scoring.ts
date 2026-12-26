import type { HairstyleType } from './recommendation.contracts.js';

// The rules that rank hairstyles for one client. Every part of a score is between 0 and 1.

export type Offer = {
  serviceId: string;
  hairstyleId: string;
  hairstyleType: HairstyleType;
  hairdresserId: string;
  price: number;
  countryCode: string;
  distanceKm: number | null;
  ratingAverage: number | null;
  ratingCount: number;
};

export type PastBooking = {
  hairstyleId: string;
  hairstyleName: string;
  hairstyleType: HairstyleType;
  hairdresserId: string;
  price: number;
  countryCode: string;
  startsAt: Date;
  rating: number | null;
};

export type Signals<O extends Offer> = {
  offers: O[];
  history: PastBooking[];
  favorites: Set<string>;
  // Keys are made with `pairKey`: country and hairstyle, then booked and candidate hairstyle.
  usualPrices: Map<string, number>;
  related: Map<string, number>;
  // Clients who booked the hairstyle nearby.
  popularity: Map<string, number>;
  now: Date;
};

export type Reason =
  | 'booked_before'
  | 'clients_also_booked'
  | 'same_type'
  | 'popular_nearby'
  | 'favorite_hairdresser'
  | 'known_hairdresser'
  | 'in_price_range'
  | 'well_rated'
  | 'close';

export type Recommendation<O extends Offer> = {
  offer: O;
  score: number;
  reasons: Reason[];
  basedOn: { id: string; name: string } | null;
  bookedBefore: boolean;
  hairdresserCount: number;
};

const HALF_LIFE_DAYS = 180;
const DAY_MS = 86_400_000;
const BAD_RATING = 2;
// Same type says little while there are only three types.
const SAME_TYPE = 0.3;
const TASTE_SHARE = 0.5;
const OFFER_SHARES = { price: 0.35, distance: 0.25, rating: 0.25, known: 0.15 };
// Someone without reviews counts as three reviews of 4: neither first nor last.
const ASSUMED_RATING = { average: 4, count: 3 };
const DISCOVERY_EVERY = 5;

export const pairKey = (first: string, second: string) => `${first}:${second}`;

// 1 today, a half after six months. A coming booking counts as today.
export function recency(startsAt: Date, now: Date): number {
  const days = Math.max(0, (now.getTime() - startsAt.getTime()) / DAY_MS);
  return 0.5 ** (days / HALF_LIFE_DAYS);
}

const wasBad = ({ rating }: PastBooking) => rating !== null && rating <= BAD_RATING;
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

// How much the client usually pays against the usual price: 1.2 is 20 % more. Few bookings stay near 1.
export function priceLevel(history: PastBooking[], usual: Map<string, number>, now: Date): number {
  let total = 0;
  let weights = 0;
  for (const booking of history) {
    const usualPrice = usual.get(pairKey(booking.countryCode, booking.hairstyleId));
    if (!usualPrice || booking.price <= 0) continue;
    const weight = recency(booking.startsAt, now);
    total += weight * Math.log(booking.price / usualPrice);
    weights += weight;
  }
  return Math.exp(total / (weights + 1));
}

// Too expensive costs twice as much as too cheap. Null when there is nothing to compare with.
export function priceFit(price: number, usualPrice: number | undefined, level: number) {
  if (!usualPrice || price <= 0) return null;
  const gap = Math.log(price / usualPrice / level);
  return Math.exp(-(gap > 0 ? gap : -gap / 2) / 0.4);
}

export function ratingScore(average: number | null, count: number): number {
  const { average: assumed, count: weight } = ASSUMED_RATING;
  const mean = ((average ?? 0) * count + assumed * weight) / (count + weight);
  return Math.min(1, Math.max(0, (mean - 3) / 2));
}

function likeness(booking: PastBooking, offer: Offer, related: Map<string, number>) {
  if (booking.hairstyleId === offer.hairstyleId) return { value: 1, why: 'booked_before' as const };
  const shared = related.get(pairKey(booking.hairstyleId, offer.hairstyleId)) ?? 0;
  const sameType =
    booking.hairstyleType === offer.hairstyleType && offer.hairstyleType !== 'other'
      ? SAME_TYPE
      : 0;
  return shared > sameType
    ? { value: shared, why: 'clients_also_booked' as const }
    : { value: sameType, why: 'same_type' as const };
}

// The less we know about the client, the more the taste of the others counts.
function tasteOf<O extends Offer>(offer: O, signals: Signals<O>, mostPopular: number) {
  const liked = signals.history.filter((booking) => !wasBad(booking));
  const links = liked.map((booking) => {
    const weight = recency(booking.startsAt, signals.now);
    const { value, why } = likeness(booking, offer, signals.related);
    return { booking, why, weight, part: weight * value };
  });
  const known = sum(links.map(({ weight }) => weight));
  const affinity = known > 0 ? sum(links.map(({ part }) => part)) / known : 0;
  const popular = mostPopular ? (signals.popularity.get(offer.hairstyleId) ?? 0) / mostPopular : 0;
  const trust = known / (known + 1);
  const strongest = links.reduce<(typeof links)[number] | undefined>(
    (best, link) => (link.part > (best?.part ?? 0) ? link : best),
    undefined,
  );
  return { value: trust * affinity + (1 - trust) * popular, popular, strongest };
}

function scoreOffer<O extends Offer>(offer: O, signals: Signals<O>, level: number) {
  const usualPrice = signals.usualPrices.get(pairKey(offer.countryCode, offer.hairstyleId));
  const price = priceFit(offer.price, usualPrice, level);
  const favorite = signals.favorites.has(offer.hairdresserId);
  const known = signals.history.some((b) => b.hairdresserId === offer.hairdresserId);
  const value =
    OFFER_SHARES.price * (price ?? 0.5) +
    OFFER_SHARES.distance * (offer.distanceKm === null ? 0.5 : Math.exp(-offer.distanceKm / 10)) +
    OFFER_SHARES.rating * ratingScore(offer.ratingAverage, offer.ratingCount) +
    OFFER_SHARES.known * (favorite || known ? 1 : 0);
  return { offer, value, price, favorite, known };
}

type ScoredOffer<O extends Offer> = ReturnType<typeof scoreOffer<O>>;

function offerReasons<O extends Offer>(scored: ScoredOffer<O>, hasHistory: boolean): Reason[] {
  const { offer, price, favorite, known } = scored;
  const reasons: Reason[] = [];
  if (favorite) reasons.push('favorite_hairdresser');
  else if (known) reasons.push('known_hairdresser');
  if (hasHistory && price !== null && price >= 0.7) reasons.push('in_price_range');
  if ((offer.ratingAverage ?? 0) >= 4.5 && offer.ratingCount >= 3) reasons.push('well_rated');
  if (offer.distanceKm !== null && offer.distanceKm <= 5) reasons.push('close');
  return reasons;
}

function byStyle<O extends Offer>(offers: O[]): O[][] {
  const groups = new Map<string, O[]>();
  for (const offer of offers) {
    const group = groups.get(offer.hairstyleId);
    if (group) group.push(offer);
    else groups.set(offer.hairstyleId, [offer]);
  }
  return [...groups.values()];
}

// The latest rating decides: a client who came back happy sees the hairdresser again.
function dislikedHairdressers(history: PastBooking[]): Set<string> {
  const latest = new Map<string, PastBooking>();
  for (const booking of history.toSorted((a, b) => a.startsAt.getTime() - b.startsAt.getTime())) {
    if (booking.rating !== null) latest.set(booking.hairdresserId, booking);
  }
  return new Set([...latest].flatMap(([id, booking]) => (wasBad(booking) ? [id] : [])));
}

// The last place of every five goes to a hairstyle the client never booked, if the four before were
// all known ones: otherwise the list would only repeat the past.
export function withDiscoveries<T extends { bookedBefore: boolean }>(ranked: T[], limit: number) {
  const left = [...ranked];
  const picked: T[] = [];
  while (picked.length < limit && left.length > 0) {
    const before = picked.slice(-(DISCOVERY_EVERY - 1));
    const due =
      picked.length % DISCOVERY_EVERY === DISCOVERY_EVERY - 1 &&
      before.every((p) => p.bookedBefore);
    const unseen = due ? left.findIndex((item) => !item.bookedBefore) : 0;
    picked.push(...left.splice(Math.max(0, unseen), 1));
  }
  return picked;
}

function recommend<O extends Offer>(
  group: O[],
  signals: Signals<O>,
  level: number,
  mostPopular: number,
): Recommendation<O>[] {
  const [best] = group
    .map((offer) => scoreOffer(offer, signals, level))
    .toSorted((a, b) => b.value - a.value || (a.offer.serviceId < b.offer.serviceId ? -1 : 1));
  if (!best) return [];
  const { offer } = best;
  const { value, popular, strongest } = tasteOf(offer, signals, mostPopular);
  const reasons = offerReasons(best, signals.history.length > 0);
  if (popular >= 0.5) reasons.unshift('popular_nearby');
  if (strongest) reasons.unshift(strongest.why);
  return [
    {
      offer,
      score: TASTE_SHARE * value + (1 - TASTE_SHARE) * best.value,
      reasons,
      basedOn: strongest
        ? { id: strongest.booking.hairstyleId, name: strongest.booking.hairstyleName }
        : null,
      bookedBefore: signals.history.some((b) => b.hairstyleId === offer.hairstyleId),
      hairdresserCount: new Set(group.map(({ hairdresserId }) => hairdresserId)).size,
    },
  ];
}

// One entry per hairstyle, with its best offer, best first.
export function rankStyles<O extends Offer>(
  signals: Signals<O>,
  limit: number,
): Recommendation<O>[] {
  const disliked = dislikedHairdressers(signals.history);
  const offers = signals.offers.filter(({ hairdresserId }) => !disliked.has(hairdresserId));
  const level = priceLevel(signals.history, signals.usualPrices, signals.now);
  const mostPopular = Math.max(0, ...signals.popularity.values());
  const ranked = byStyle(offers)
    .flatMap((group) => recommend(group, signals, level, mostPopular))
    .toSorted((a, b) => b.score - a.score || (a.offer.hairstyleId < b.offer.hairstyleId ? -1 : 1));
  return withDiscoveries(ranked, limit);
}
