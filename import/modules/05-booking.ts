import { add, asDate, type Ctx, orNull, readAll, text } from '../lib.js';
import { addPlace, toMinor } from '../shared.js';
import { hairdresserInfo, salonInfo } from './02-professionals.js';
import { offerService, offersByHairdresser, officialByName, salonStyle } from './03-catalogue.js';

/** Local wall-clock time in a timezone to a UTC date. */
function localToUtc(date: Date, time: string, timezone: string): Date {
  const [h = 0, m = 0, s = 0] = time.split(':').map(Number);
  const wall = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), h, m, s);
  const offsetAt = (t: number) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    }).formatToParts(new Date(t));
    const v = (k: string) => Number(parts.find((p) => p.type === k)?.value);
    return Date.UTC(v('year'), v('month') - 1, v('day'), v('hour'), v('minute'), v('second')) - t;
  };
  const guess = wall - offsetAt(wall);
  return new Date(wall - offsetAt(guess));
}

type Status =
  'pending' | 'accepted' | 'rescheduling' | 'refused' | 'cancelled' | 'completed' | 'no_show';
const LIVE = new Set<Status>(['pending', 'accepted', 'rescheduling']);
const STATUS: Record<string, Status> = {
  confirme: 'accepted',
  accepte: 'accepted',
  attente: 'pending',
  'attente-confirmation': 'pending',
  'attente-paiement': 'pending',
  updated: 'accepted',
  refuse: 'refused',
  annule: 'cancelled',
  termine: 'completed',
  no_show: 'no_show',
};
const OUTCOME: Record<string, string> = {
  choisie: 'client_chose',
  origine_repondue: 'original_answered',
  expiree: 'expired',
  aucune_candidate: 'nobody_found',
  pool_epuise: 'nobody_found',
  annulee: 'cancelled',
  desactivee: 'cancelled',
};
const OFFER: Record<string, string> = {
  attente: 'waiting',
  accepte: 'accepted',
  refuse: 'declined',
  choisi: 'chosen',
  clos: 'closed',
  expire_rotation: 'closed',
};

/** Module 6: reservations, their cancellations, and the searches for another hairdresser. */
export async function importBooking(ctx: Ctx) {
  const now = new Date();
  const rows = await readAll<Record<string, any>>(
    ctx,
    `SELECT r.*, cl.id_utlr AS client_user, d.date_dispo AS slot_date, d.id_coifr AS slot_hairdresser
     FROM Reservation r
     LEFT JOIN Client cl ON cl.id = r.id_client
     LEFT JOIN Disponibilite d ON d.id = r.id_dispo
     ORDER BY r.id`,
    'Reservation',
  );
  const offers = await readAll<Record<string, any>>(
    ctx,
    'SELECT id, id_coifr FROM CoiffeurCoiffure',
    'CoiffeurCoiffure (for reservations)',
  );
  const offerHairdresser = new Map(offers.map((o) => [o.id as number, o.id_coifr as number]));
  const salonCoiffure = new Set(
    (
      await readAll<{ id: number }>(
        ctx,
        'SELECT id FROM Coiffure WHERE salon_id IS NOT NULL',
        'Coiffure (for reservations)',
      )
    ).map((c) => c.id),
  );

  const busy = new Map<string, { start: number; end: number }[]>(); // live intervals per hairdresser
  const homePlace = new Map<string, string>();

  for (const r of rows) {
    const hdOld = r.id_coiffeur ?? r.slot_hairdresser;
    const hd = hairdresserInfo.get(hdOld);
    const clientId = r.client_user != null ? ctx.ids.find('user', r.client_user) : undefined;
    if (!hd) {
      ctx.report.drop('Reservation', 'hairdresser has no imported profile');
      continue;
    }
    if (!clientId) {
      ctx.report.drop('Reservation', 'client not found');
      continue;
    }
    const date = r.date_dispo ?? r.slot_date;
    if (!date || !r.h_rdv) {
      ctx.report.drop('Reservation', 'no date or time');
      continue;
    }

    // id_coif is a hairdresser service, or a salon hairstyle when the service id is not theirs
    let service =
      offerHairdresser.get(r.id_coif) === hdOld || !salonCoiffure.has(r.id_coif)
        ? offerService.get(r.id_coif)
        : (salonStyle.get(r.id_coif) ?? offerService.get(r.id_coif));
    if (!service) {
      // the service was deleted since: find the hairstyle again by the name kept on the booking
      const name = text(r.nom_coiffure).toLowerCase();
      service = offersByHairdresser.get(hdOld)?.get(name) ?? officialByName.get(name);
      if (service)
        ctx.report.guess('booking of a deleted service: hairstyle found again by its name');
    }
    if (!service) {
      ctx.report.drop('Reservation', 'its hairstyle or service was not imported');
      continue;
    }

    const startsAt = localToUtc(date, String(r.h_rdv), hd.timezone);
    const endsAt = new Date(startsAt.getTime() + service.minutes * 60_000);
    const created = asDate(r.created_date) ?? startsAt;
    const mode = r.moblt === 'dom_utlr' ? 'client_home' : 'pro_place';
    let status = STATUS[r.etat] ?? 'cancelled';
    let systemReason: string | null = null;

    // a booking that is still open but already in the past can no longer happen
    if (LIVE.has(status) && endsAt < now) {
      if (status === 'accepted') {
        status = 'completed';
        ctx.report.guess('accepted booking in the past, never finalised: marked completed');
      } else {
        status = 'cancelled';
        systemReason = 'expired: nobody answered before the date';
        ctx.report.guess('pending booking in the past: cancelled by the system');
      }
    }
    if (LIVE.has(status)) {
      const list = busy.get(hd.userId) ?? [];
      const clash = list.some((b) => startsAt.getTime() < b.end && b.start < endsAt.getTime());
      if (clash) {
        status = 'cancelled';
        systemReason = 'overlapped another booking of the same hairdresser';
        ctx.report.guess('open booking overlapping another one: cancelled by the system');
      } else {
        list.push({ start: startsAt.getTime(), end: endsAt.getTime() });
        busy.set(hd.userId, list);
      }
    }

    // where it happens: client homes have no coordinates, so the hairdresser position stands in
    let placeId = hd.placeId;
    if (mode === 'client_home' && hd.lat != null && hd.lng != null) {
      const label = text(r.lieux);
      const key = `${hdOld}:${label}`;
      let known = homePlace.get(key);
      if (!known) {
        known = addPlace(ctx, {
          label,
          lat: hd.lat,
          lng: hd.lng,
          country: hd.country,
          timezone: hd.timezone,
        });
        homePlace.set(key, known);
      }
      placeId = known;
    }
    if (mode === 'client_home') {
      ctx.report.guess(
        'client home booking: no coordinates in the old data, hairdresser position used',
      );
    }

    const id = ctx.ids.make('reservation', r.id, created);
    add(ctx, 'reservations', {
      id,
      client_id: clientId,
      hairdresser_id: hd.userId,
      salon_id: hd.memberOfSalon != null ? (salonInfo.get(hd.memberOfSalon)?.id ?? null) : null,
      hairstyle_id: service.hairstyleId,
      starts_at: startsAt,
      duration_minutes: service.minutes,
      price: toMinor(r.prix_coiffure, hd.country),
      travel_fee: toMinor(r.frais_deplacement, hd.country),
      mode,
      place_id: placeId,
      status,
      created_at: created,
    });
    ctx.report.keep('Reservation');

    if (status === 'cancelled') {
      const reason = orNull(r.updating_reason) ?? systemReason ?? '';
      const bySystem =
        systemReason != null ||
        /^R.servation expir/i.test(reason) ||
        /^Braidsbook:/.test(reason) ||
        reason === 'REPLACED_BY_BROADCAST';
      if (!bySystem)
        ctx.report.guess('who cancelled is not in the old data: the client is recorded');
      add(ctx, 'reservation_cancellations', {
        reservation_id: id,
        cancelled_by: bySystem ? null : clientId,
        reason: reason.startsWith('REPLACED')
          ? 'replaced by a search for another hairdresser'
          : reason,
        cancelled_at: created,
      });
    }
  }

  // ---- searches for another hairdresser -------------------------------------------------------
  const broadcasts = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM Broadcast ORDER BY id',
    'Broadcast',
  );
  const searchOf = new Map<number, string>(); // old broadcast id -> reservation id
  for (const b of broadcasts) {
    const reservationId = ctx.ids.find('reservation', b.reservation_id);
    if (!reservationId) {
      ctx.report.drop('Broadcast', 'its reservation was not imported');
      continue;
    }
    searchOf.set(b.id, reservationId);
    add(ctx, 'reservation_searches', {
      reservation_id: reservationId,
      started_at: asDate(b.started_at) ?? new Date(),
      search_until: asDate(b.scheduled_close_at) ?? asDate(b.clos_at) ?? new Date(),
      closed_at: asDate(b.clos_at),
      outcome: b.clos_at ? (OUTCOME[b.clos_reason] ?? 'expired') : null,
    });
    ctx.report.keep('Broadcast');
  }
  const bOffers = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM BroadcastOffer ORDER BY id',
    'BroadcastOffer',
  );
  const offerSeen = new Set<string>();
  for (const o of bOffers) {
    const reservationId = searchOf.get(o.broadcast_id);
    const hd = hairdresserInfo.get(o.hdrs_id);
    if (!reservationId || !hd) {
      ctx.report.drop('BroadcastOffer', 'its search or hairdresser was not imported');
      continue;
    }
    const key = `${reservationId}:${hd.userId}`;
    if (offerSeen.has(key)) continue;
    offerSeen.add(key);
    add(ctx, 'search_offers', {
      reservation_id: reservationId,
      hairdresser_id: hd.userId,
      status: OFFER[o.etat] ?? 'closed',
      answered_at: asDate(o.answered_at),
      new_reservation_id:
        o.new_reservation_id != null
          ? (ctx.ids.find('reservation', o.new_reservation_id) ?? null)
          : null,
    });
    ctx.report.keep('BroadcastOffer');
  }
}
