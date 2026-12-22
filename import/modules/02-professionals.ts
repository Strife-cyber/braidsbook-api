import { add, asDate, type Ctx, orNull, readAll, text, uuid7At } from '../lib.js';
import { addPlace, countryFromPoint, timezoneAt, toMinor } from '../shared.js';
import { userCountry, userEmail } from './01-identity.js';

const SERVICE_MODE: Record<string, string> = {
  dom_utlr: 'client_home',
  dom_coifr: 'pro_place',
  everywhere: 'both',
};
const STAFF_ROLE: Record<string, number> = {
  apprentice: 1,
  junior_stylist: 2,
  stylist: 3,
  senior_stylist: 4,
};

export interface HairdresserInfo {
  userId: string;
  country: string;
  /** Old salon id, only when the hairdresser really became a member of that salon. */
  memberOfSalon: number | null;
  calendarId: string;
  placeId: string;
  lat: number | null;
  lng: number | null;
  timezone: string;
}
export interface SalonInfo {
  id: string;
  country: string;
  ownerUserId: string;
  calendarId: string;
}
/** By old Salon id. */
export const salonInfo = new Map<number, SalonInfo>();
/** By old Coiffeur id. Read by the later modules. */
export const hairdresserInfo = new Map<number, HairdresserInfo>();
/** hairdresser_photos already queued, as "hairdresserId:fileId". */
export const photoSeen = new Set<string>();

function newCalendar(ctx: Ctx): string {
  const id = uuid7At(new Date());
  add(ctx, 'calendars', { id });
  return id;
}

/** Modules 2 and 3: places, salons, hairdressers, memberships, invitations and photos. */
export async function importProfessionals(ctx: Ctx) {
  salonInfo.clear();
  hairdresserInfo.clear();
  photoSeen.clear();
  // ---- salons -------------------------------------------------------------------------------
  const salons = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM Salon ORDER BY id',
    'Salon',
  );
  const salonPlace = new Map<number, string>();
  const salonTimezone = new Map<number, string>();
  for (const s of salons) {
    if (s.latitude == null || s.longitude == null) {
      ctx.report.drop('Salon', 'no coordinates: no place, and a salon needs one');
      continue;
    }
    const country = countryFromPoint(Number(s.latitude), Number(s.longitude));
    if (!country) {
      ctx.report.drop('Salon', 'position outside the supported countries');
      continue;
    }
    const id = ctx.ids.make('salon', s.id, asDate(s.created_date));
    const placeId = addPlace(ctx, {
      label: text(s.address),
      lat: Number(s.latitude),
      lng: Number(s.longitude),
      country,
      timezone: timezoneAt(Number(s.latitude), Number(s.longitude)),
    });
    salonPlace.set(s.id, placeId);
    salonTimezone.set(s.id, timezoneAt(Number(s.latitude), Number(s.longitude)));
    const calendarId = newCalendar(ctx);
    salonInfo.set(s.id, {
      id,
      country,
      ownerUserId: ctx.ids.get('user', s.owner_id),
      calendarId,
    });
    const ownerEmailFallback = !orNull(s.email);
    if (ownerEmailFallback) ctx.report.guess('salon without email: the owner email was used');
    if (!orNull(s.phone))
      ctx.report.guess('salon without phone: kept as empty text (required in the new schema)');
    add(ctx, 'salons', {
      id,
      owner_id: ctx.ids.get('user', s.owner_id),
      name: text(s.name),
      description: text(s.description),
      phone: text(s.phone),
      email: orNull(s.email) ?? userEmail.get(s.owner_id) ?? '',
      place_id: placeId,
      calendar_id: calendarId,
      logo_file_id: ctx.files.idFor(s.pp_link, asDate(s.created_date)),
      cover_file_id: ctx.files.idFor(s.cover_link, asDate(s.created_date)),
      status: s.status,
      created_at: asDate(s.created_date) ?? new Date(),
    });
    ctx.report.keep('Salon');
  }

  const gallery = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM SalonGallery ORDER BY salon_id, sort_order, id',
    'SalonGallery',
  );
  for (const g of gallery) {
    const salonId = ctx.ids.find('salon', g.salon_id);
    if (!salonId) {
      ctx.report.drop('SalonGallery', 'salon was not imported');
      continue;
    }
    add(ctx, 'salon_photos', {
      salon_id: salonId,
      file_id: ctx.files.idFor(g.image_url, asDate(g.created_at)),
    });
    ctx.report.keep('SalonGallery');
  }

  // ---- hairdressers --------------------------------------------------------------------------
  const hairdressers = await readAll<Record<string, any>>(
    ctx,
    `SELECT c.*, u.address, u.created_date AS user_created, l.lattitude AS lat, l.longitude AS lng
     FROM Coiffeur c JOIN Utilisateur u ON u.id = c.id_utlr
     LEFT JOIN Localisation l ON l.id_coifr = c.id ORDER BY c.id`,
    'Coiffeur',
  );
  const imported = new Set<number>(); // old coiffeur ids with a hairdressers row
  const hairdresserByUser = new Map<number, string>();
  for (const c of hairdressers) {
    const country = userCountry.get(c.id_utlr) ?? 'CA';
    let placeId: string | undefined;
    const placeCountry = countryFromPoint(c.lat, c.lng);
    if (c.lat != null && placeCountry) {
      placeId = addPlace(ctx, {
        label: text(c.address),
        lat: Number(c.lat),
        lng: Number(c.lng),
        country: placeCountry,
        timezone: timezoneAt(Number(c.lat), Number(c.lng)),
      });
    } else if (c.salon_id != null && salonPlace.has(c.salon_id)) {
      placeId = salonPlace.get(c.salon_id);
      ctx.report.guess('hairdresser without a usable position: the salon place was used');
    }
    if (!placeId) {
      ctx.report.drop(
        'Coiffeur',
        c.lat != null
          ? 'position outside the supported countries, no salon place: user kept, no hairdresser profile'
          : 'no position and no salon place: user kept, no hairdresser profile',
      );
      continue;
    }
    const userId = ctx.ids.get('user', c.id_utlr);
    imported.add(c.id);
    hairdresserByUser.set(c.id_utlr, userId);
    ctx.ids.set('hairdresser', c.id, userId);
    const info: HairdresserInfo = {
      userId,
      country: placeCountry ?? country,
      memberOfSalon: null,
      calendarId: newCalendar(ctx),
      placeId,
      lat: c.lat != null ? Number(c.lat) : null,
      lng: c.lng != null ? Number(c.lng) : null,
      timezone:
        c.lat != null && placeCountry
          ? timezoneAt(Number(c.lat), Number(c.lng))
          : (salonTimezone.get(c.salon_id) ?? 'America/Toronto'),
    };
    hairdresserInfo.set(c.id, info);
    add(ctx, 'hairdressers', {
      user_id: userId,
      service_mode: SERVICE_MODE[c.moblt ?? 'everywhere'] ?? 'both',
      travel_fee: toMinor(c.montant_deplacement, placeCountry ?? country),
      bio: text(c.descrt),
      place_id: placeId,
      calendar_id: info.calendarId,
    });
    ctx.report.keep('Coiffeur');

    // membership
    if (c.salon_id != null) {
      const salonId = ctx.ids.find('salon', c.salon_id);
      if (!salonId) {
        ctx.report.drop(
          'Coiffeur.salon_id',
          'salon was not imported: hairdresser is independent now',
        );
      } else if (c.member_status === 'terminated') {
        ctx.report.drop('Coiffeur.salon_id', 'terminated member');
      } else {
        add(ctx, 'salon_members', {
          hairdresser_id: userId,
          salon_id: salonId,
          staff_role_id: STAFF_ROLE[c.role] ?? 2,
          status: c.member_status,
          joined_at: asDate(c.joined_salon_at) ?? asDate(c.user_created) ?? new Date(),
        });
        info.memberOfSalon = c.salon_id;
        ctx.report.keep('Coiffeur.salon_id');
      }
    }
  }

  // ---- invitations: only the ones still waiting ----------------------------------------------
  const invitations = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM SalonInvitation',
    'SalonInvitation',
  );
  const now = Date.now();
  for (const i of invitations) {
    const salonId = ctx.ids.find('salon', i.salon_id);
    const hairdresserId =
      hairdresserByUser.get(i.hairdresser_id) ?? ctx.ids.find('hairdresser', i.hairdresser_id);
    const exp = asDate(i.expires_at);
    if (i.status !== 'pending')
      ctx.report.drop(
        'SalonInvitation',
        `status ${i.status}: an invitation exists only while pending`,
      );
    else if (!exp || exp.getTime() < now)
      ctx.report.drop('SalonInvitation', 'pending but already expired');
    else if (!salonId || !hairdresserId)
      ctx.report.drop('SalonInvitation', 'salon or hairdresser not imported');
    else {
      add(ctx, 'salon_invitations', {
        salon_id: salonId,
        hairdresser_id: hairdresserId,
        invited_by: ctx.ids.get('user', i.invited_by),
        expires_at: exp,
      });
      ctx.report.keep('SalonInvitation');
    }
  }

  // ---- hairdresser photos: gallery files, plus legacy gallery images not already in it --------
  const photos = await readAll<Record<string, any>>(
    ctx,
    `SELECT g.user_id AS uid, f.file_url AS url, f.created_date AS at, 'Galery' AS src FROM Galery g
       JOIN File f ON f.id = g.file_id WHERE f.type = 'image'
     UNION
     SELECT i.id_utlr, i.image_link, i.created_date, 'Image' FROM Image i
       WHERE i.id_type = 3 AND i.image_link NOT IN (SELECT file_url FROM File WHERE file_url IS NOT NULL)`,
    'Galery+Image',
  );
  const seen = photoSeen;
  for (const p of photos) {
    const hairdresserId = hairdresserByUser.get(p.uid);
    if (!hairdresserId) {
      ctx.report.drop('Galery+Image', 'owner is not an imported hairdresser');
      continue;
    }
    const fileId = ctx.files.idFor(p.url, asDate(p.at));
    const key = `${hairdresserId}:${fileId}`;
    if (!fileId || seen.has(key)) {
      ctx.report.drop('Galery+Image', 'same picture twice');
      continue;
    }
    seen.add(key);
    add(ctx, 'hairdresser_photos', { hairdresser_id: hairdresserId, file_id: fileId });
    ctx.report.keep('Galery+Image');
  }
}
