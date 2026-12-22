import { moneySchema } from '../../common/money/money.js';
import type { BookableOffer } from '../../professionals/offer.service.js';
import type { ReservationRow } from '../reservation-writer.service.js';

export function termsOf(offer: BookableOffer, mode: ReservationRow['mode']) {
  const currency = moneySchema.shape.currency.parse(offer.currency);
  const travelFee = mode === 'client_home' ? offer.travelFee : 0;
  return {
    durationMinutes: offer.durationMinutes,
    distanceKm: offer.distanceKm ?? 0,
    price: { amount: offer.price, currency },
    travelFee: { amount: travelFee, currency },
    total: { amount: offer.price + travelFee, currency },
  };
}
