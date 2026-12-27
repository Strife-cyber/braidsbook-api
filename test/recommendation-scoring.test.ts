import { expect, test } from 'vitest';
import {
  bestOffers,
  type Offer,
  type PastBooking,
  pairKey,
  priceFit,
  priceLevel,
  rankStyles,
  ratingScore,
  recency,
  type Signals,
  withDiscoveries,
} from '../src/recommendations/style-scoring.js';

const now = new Date('2026-06-01T00:00:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

const offer = (style: string, more: Partial<Offer> = {}): Offer => ({
  serviceId: `${style}-${more.hairdresserId ?? 'h'}`,
  hairstyleId: style,
  hairstyleType: 'other',
  hairdresserId: 'h',
  price: 10_000,
  countryCode: 'CA',
  distanceKm: 3,
  ratingAverage: null,
  ratingCount: 0,
  ...more,
});
const booked = (style: string, more: Partial<PastBooking> = {}): PastBooking => ({
  hairstyleId: style,
  hairstyleName: style,
  hairstyleType: 'other',
  hairdresserId: 'past',
  price: 10_000,
  countryCode: 'CA',
  startsAt: daysAgo(30),
  rating: null,
  ...more,
});
const signals = (more: Partial<Signals<Offer>>): Signals<Offer> => ({
  offers: [],
  history: [],
  favorites: new Set(),
  usualPrices: new Map(),
  related: new Map(),
  popularity: new Map(),
  now,
  ...more,
});
const order = (more: Partial<Signals<Offer>>) =>
  rankStyles(signals(more), 10).map((item) => item.offer.hairstyleId);

test('an old booking counts less, and a coming one no more than one of today', () => {
  expect(recency(now, now)).toBe(1);
  expect(recency(daysAgo(180), now)).toBeCloseTo(0.5);
  expect(recency(daysAgo(-10), now)).toBe(1);
});

test('the price level compares with the usual price of each country, never amounts', () => {
  const usual = new Map([
    [pairKey('CA', 'a'), 10_000],
    [pairKey('CM', 'a'), 15_000],
  ]);
  const inCanada = priceLevel([booked('a', { price: 20_000 })], usual, now);
  const inCameroon = priceLevel([booked('a', { price: 30_000, countryCode: 'CM' })], usual, now);
  expect(inCanada).toBeGreaterThan(1.2);
  expect(inCanada).toBeLessThan(2);
  expect(inCameroon).toBeCloseTo(inCanada);
  expect(priceLevel([], usual, now)).toBe(1);
  expect(priceLevel([booked('a', { price: 0 }), booked('unknown')], usual, now)).toBe(1);
});

test('too expensive is worse than too cheap, and an unknown price is not judged', () => {
  expect(priceFit(10_000, 10_000, 1)).toBe(1);
  expect(priceFit(20_000, 10_000, 1)).toBeLessThan(priceFit(5000, 10_000, 1) ?? 0);
  expect(priceFit(20_000, 10_000, 2)).toBe(1);
  expect(priceFit(10_000, undefined, 1)).toBeNull();
  expect(priceFit(0, 10_000, 1)).toBeNull();
});

test('a hairdresser without reviews stands between a bad one and a proven one', () => {
  const unknown = ratingScore(null, 0);
  expect(unknown).toBeGreaterThan(ratingScore(3, 10));
  expect(unknown).toBeLessThan(ratingScore(4.8, 10));
  expect(ratingScore(5, 1)).toBeLessThan(ratingScore(4.9, 50));
});

test('a new client sees what is popular nearby; a known one sees their own taste first', () => {
  const offers = [offer('popular'), offer('mine')];
  const popularity = new Map([['popular', 10]]);
  expect(order({ offers, popularity })).toEqual(['popular', 'mine']);
  const history = [booked('mine'), booked('mine', { startsAt: daysAgo(60) })];
  expect(order({ offers, popularity, history })).toEqual(['mine', 'popular']);
});

test('a hairstyle nobody offers any more does not make the others look less popular', () => {
  const popularity = new Map([
    ['withdrawn', 50],
    ['offered', 10],
  ]);
  const [item] = rankStyles(signals({ offers: [offer('offered')], popularity }), 10);
  expect(item?.reasons).toContain('popular_nearby');
});

test('what similar clients booked comes before a hairstyle of the same type', () => {
  const offers = [
    offer('type', { hairstyleType: 'braided' }),
    offer('shared', { hairstyleType: 'unbraided' }),
    offer('nothing', { hairstyleType: 'unbraided' }),
  ];
  const history = [booked('mine', { hairstyleType: 'braided' })];
  const related = new Map([[pairKey('mine', 'shared'), 0.6]]);
  const items = rankStyles(signals({ offers, history, related }), 10);
  expect(items.map((item) => item.offer.hairstyleId)).toEqual(['shared', 'type', 'nothing']);
  expect(items.map((item) => item.reasons[0])).toEqual([
    'clients_also_booked',
    'same_type',
    'close',
  ]);
  expect(items[0]?.basedOn).toEqual({ id: 'mine', name: 'mine' });
  expect(items[2]?.basedOn).toBeNull();
});

test('the type "other" links nothing', () => {
  const [item] = rankStyles(signals({ offers: [offer('a')], history: [booked('b')] }), 10);
  expect(item?.reasons).not.toContain('same_type');
});

test('each hairstyle comes once, with the offer that suits the client best', () => {
  const offers = [
    offer('a', { hairdresserId: 'far', distanceKm: 18 }),
    offer('a', { hairdresserId: 'near', distanceKm: 1 }),
    offer('a', { hairdresserId: 'saved', distanceKm: 2 }),
  ];
  const best = (more: Partial<Signals<Offer>>) => rankStyles(signals({ offers, ...more }), 10);
  expect(best({})).toHaveLength(1);
  expect(best({})[0]).toMatchObject({ offer: { hairdresserId: 'near' } });
  const [favorite] = best({ favorites: new Set(['saved']) });
  expect(favorite?.offer.hairdresserId).toBe('saved');
  expect(favorite?.reasons).toContain('favorite_hairdresser');
});

test('the best offers are the same when the offers come in batches, in any order', () => {
  const offers = [
    offer('a', { hairdresserId: 'near', distanceKm: 1 }),
    offer('b'),
    offer('a', { hairdresserId: 'saved', distanceKm: 2 }),
    offer('a', { hairdresserId: 'far', distanceKm: 18 }),
    offer('b', { serviceId: 'b-h', hairdresserId: 'same score' }),
  ];
  const client = signals({ favorites: new Set(['saved']) });
  const inBatches = (list: Offer[]) => {
    let kept: Offer[] = [];
    for (const next of list) {
      kept = bestOffers([...kept, next], client).map((best) => best.offer);
    }
    return kept
      .map(({ hairstyleId, hairdresserId }) => `${hairstyleId} ${hairdresserId}`)
      .toSorted();
  };
  expect(inBatches(offers)).toEqual(['a saved', 'b h']);
  expect(inBatches(offers.toReversed())).toEqual(['a saved', 'b h']);
});

test('a badly rated booking does not make its hairstyle a favourite', () => {
  const offers = [offer('hated'), offer('new')];
  const history = [booked('hated', { rating: 1 })];
  const [first] = rankStyles(signals({ offers, history, popularity: new Map([['new', 1]]) }), 10);
  expect(first?.offer.hairstyleId).toBe('new');
});

test('the fifth place goes to something new when the four before are known', () => {
  const item = (id: string, bookedBefore: boolean) => ({ id, bookedBefore });
  const known = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => item(id, true));
  const ids = (list: { id: string }[]) => list.map(({ id }) => id).join('');
  expect(ids(withDiscoveries([...known, item('N', false)], 6))).toBe('abcdNe');
  expect(ids(withDiscoveries(known, 6))).toBe('abcdef');
  expect(ids(withDiscoveries([item('N', false), ...known], 5))).toBe('Nabcd');
  // Four in a row count from any place.
  const late = [item('N', false), ...known, item('M', false)];
  expect(ids(withDiscoveries(late, 7))).toBe('NabcdMe');
  expect(ids(withDiscoveries(known, 2))).toBe('ab');
});
