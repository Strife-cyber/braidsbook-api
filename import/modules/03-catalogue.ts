import { add, asDate, type Ctx, orNull, readAll, text, uuid7At } from '../lib.js';
import { toMinor } from '../shared.js';
import { hairdresserInfo, photoSeen, salonInfo } from './02-professionals.js';

const HAIRSTYLE_TYPE: Record<number, string> = { 1: 'braided', 2: 'unbraided', 3: 'other' };

/** What a reservation needs from the catalogue: the hairstyle and how long it takes. */
export const offerService = new Map<number, { hairstyleId: string; minutes: number }>();
/** For reservations whose service was deleted: found again by hairstyle name. */
export const offersByHairdresser = new Map<
  number,
  Map<string, { hairstyleId: string; minutes: number }>
>();
export const officialByName = new Map<string, { hairstyleId: string; minutes: number }>();
export const salonStyle = new Map<number, { hairstyleId: string; minutes: number }>();

/** "02:30:00" to minutes; 0 or missing gives null. */
function minutes(t: unknown): number | null {
  if (typeof t !== 'string') return null;
  const [h = 0, m = 0, sec = 0] = t.split(':').map(Number);
  const total = Math.round(h * 60 + m + sec / 60);
  return total > 0 ? total : null;
}

/** The old image columns hold a JSON list of urls as text. */
function urls(v: unknown): string[] {
  if (typeof v !== 'string' || !v.trim()) return [];
  try {
    const list = JSON.parse(v);
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string' && x) : [];
  } catch {
    return [];
  }
}

/** Module 4: hairstyles, their photos, and who offers them for which price. */
export async function importCatalogue(ctx: Ctx) {
  offerService.clear();
  offersByHairdresser.clear();
  officialByName.clear();
  salonStyle.clear();
  const imagesSeen = new Set<string>();
  const addImages = (
    hairstyleId: string,
    list: (string | null | undefined)[],
    at?: Date | null,
  ) => {
    for (const u of list) {
      const fileId = ctx.files.idFor(u, at);
      if (!fileId || imagesSeen.has(`${hairstyleId}:${fileId}`)) continue;
      imagesSeen.add(`${hairstyleId}:${fileId}`);
      add(ctx, 'hairstyle_images', { hairstyle_id: hairstyleId, file_id: fileId });
    }
  };

  // Official hairstyles are created by an admin; the first imported admin is used.
  const admins = await readAll<{ id: string }>(
    ctx,
    "SELECT id FROM Admin ORDER BY admin_type = 'root' DESC, id",
    'Admin (as hairstyle author)',
  );
  const adminId = admins.map((a) => ctx.ids.find('admin', a.id)).find(Boolean);
  if (!adminId) throw new Error('No admin was imported: official hairstyles need an author');

  const coiffures = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM Coiffure ORDER BY id',
    'Coiffure',
  );
  const byId = new Map(coiffures.map((c) => [c.id as number, c]));
  const hairstyleOf = new Map<number, string>(); // old Coiffure id -> new hairstyle id
  const salonServices = new Map<string, { id: string; price: number; minutes: number }>();
  const createHairstyle = (
    key: string,
    row: { createdBy: string; official: boolean; name: string; description: string; type: string },
    at: Date | null,
  ) => {
    const id = ctx.ids.make('hairstyle', key, at);
    add(ctx, 'hairstyles', {
      id,
      created_by: row.createdBy,
      is_official: row.official,
      name: row.name,
      description: row.description,
      type: row.type,
    });
    return id;
  };

  // official hairstyles
  for (const c of coiffures) {
    if (c.salon_id != null || c.is_perso) continue;
    const id = createHairstyle(
      `c${c.id}`,
      {
        createdBy: adminId,
        official: true,
        name: text(c.nom),
        description: text(c.descrt),
        type: HAIRSTYLE_TYPE[c.id_type] ?? 'other',
      },
      asDate(c.created_date),
    );
    hairstyleOf.set(c.id, id);
    officialByName.set(text(c.nom).toLowerCase(), {
      hairstyleId: id,
      minutes: minutes(c.temps_moy) ?? 120,
    });
    addImages(id, urls(c.images), asDate(c.created_date));
    ctx.report.keep('Coiffure');
  }

  // salon hairstyles and the salon services they come with
  for (const c of coiffures) {
    if (c.salon_id == null) continue;
    const salon = salonInfo.get(c.salon_id);
    if (!salon) {
      ctx.report.drop('Coiffure', 'salon was not imported');
      continue;
    }
    if (!c.is_active) {
      ctx.report.drop('Coiffure', 'inactive salon service');
      continue;
    }
    if (c.base_price == null || !c.duration_minutes) {
      ctx.report.drop('Coiffure', 'salon service without price or duration');
      continue;
    }
    const id = createHairstyle(
      `c${c.id}`,
      {
        createdBy: salon.ownerUserId,
        official: false,
        name: text(c.nom),
        description: text(c.descrt),
        type: HAIRSTYLE_TYPE[c.id_type] ?? 'other',
      },
      asDate(c.created_date),
    );
    hairstyleOf.set(c.id, id);
    salonStyle.set(c.id, { hairstyleId: id, minutes: c.duration_minutes });
    addImages(id, [orNull(c.image_url)], asDate(c.created_date));
    const price = toMinor(c.base_price, salon.country);
    const serviceId = uuid7At(asDate(c.created_date));
    salonServices.set(`${c.salon_id}:${id}`, { id: serviceId, price, minutes: c.duration_minutes });
    add(ctx, 'salon_services', {
      id: serviceId,
      salon_id: salon.id,
      hairstyle_id: id,
      price,
      duration_minutes: c.duration_minutes,
    });
    ctx.report.keep('Coiffure');
  }

  // what each hairdresser offers
  const offers = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM CoiffeurCoiffure ORDER BY id',
    'CoiffeurCoiffure',
  );
  // Many services have a price but no duration. The middle of what other hairdressers set for the
  // same hairstyle is used, or two hours when nobody did.
  const durations = new Map<number, number[]>();
  for (const o of offers) {
    const m = minutes(o.temps);
    if (m && o.id_coif != null) durations.set(o.id_coif, [...(durations.get(o.id_coif) ?? []), m]);
  }
  const typicalMinutes = (styleId: number | null | undefined): number | null => {
    const list = [...(durations.get(styleId ?? -1) ?? [])].sort((a, b) => a - b);
    return list.length ? (list[Math.floor(list.length / 2)] ?? null) : null;
  };
  const offerOwner = new Map<number, string>(); // old CoiffeurCoiffure id -> hairdresser user id
  for (const o of offers) {
    const hd = hairdresserInfo.get(o.id_coifr);
    if (!hd) {
      ctx.report.drop('CoiffeurCoiffure', 'hairdresser has no imported profile');
      continue;
    }
    const style = o.id_coif != null ? byId.get(o.id_coif) : undefined;
    const price =
      o.prix != null
        ? Number(o.prix)
        : style
          ? Number(style.prix_moy ?? style.base_price ?? NaN)
          : NaN;
    const mins =
      minutes(o.temps) ??
      o.hairdresser_duration ??
      (style ? (minutes(style.temps_moy) ?? style.duration_minutes) : null) ??
      (style && !Number.isNaN(price) ? (typicalMinutes(style.id) ?? 120) : null);
    if (Number.isNaN(price) || !mins) {
      ctx.report.drop('CoiffeurCoiffure', 'no price or duration, even from the hairstyle default');
      continue;
    }
    if (o.prix == null || o.temps == null) {
      ctx.report.guess(
        'service without own price or duration: hairstyle default, or the typical duration for it (2h if none)',
      );
    }
    const minor = toMinor(price, hd.country);
    const at = asDate(o.created_date);

    // which hairstyle
    let hairstyleId: string | undefined;
    if (!style) {
      hairstyleId = createHairstyle(
        `o${o.id}`,
        {
          createdBy: hd.userId,
          official: false,
          name: text(o.nom),
          description: text(o.descrt),
          type: 'other',
        },
        at,
      );
      addImages(hairstyleId, urls(o.images), at);
    } else if (hairstyleOf.has(style.id)) {
      hairstyleId = hairstyleOf.get(style.id);
    } else if (style.is_perso && style.salon_id == null) {
      hairstyleId = createHairstyle(
        `c${style.id}`,
        {
          createdBy: hd.userId,
          official: false,
          name: text(style.nom),
          description: text(style.descrt),
          type: HAIRSTYLE_TYPE[style.id_type] ?? 'other',
        },
        asDate(style.created_date),
      );
      hairstyleOf.set(style.id, hairstyleId);
      addImages(hairstyleId, urls(o.images), at);
    }
    if (!hairstyleId) {
      ctx.report.drop('CoiffeurCoiffure', 'its salon hairstyle was not imported');
      continue;
    }

    if (style?.salon_id != null && hd.memberOfSalon !== style.salon_id) {
      ctx.report.drop('CoiffeurCoiffure', 'salon hairstyle offered by someone who is not a member');
      continue;
    }

    offerOwner.set(o.id, hd.userId);
    offerService.set(o.id, { hairstyleId, minutes: mins });
    const byName = offersByHairdresser.get(o.id_coifr) ?? new Map();
    byName.set((text(o.nom) || text(style?.nom)).toLowerCase(), { hairstyleId, minutes: mins });
    offersByHairdresser.set(o.id_coifr, byName);
    if (hd.memberOfSalon == null) {
      add(ctx, 'hairdresser_services', {
        id: uuid7At(at),
        hairdresser_id: hd.userId,
        hairstyle_id: hairstyleId,
        price: minor,
        duration_minutes: mins,
      });
      ctx.report.keep('CoiffeurCoiffure');
      continue;
    }

    // a salon member: the salon offers the hairstyle, the member is assigned to it
    const salon = salonInfo.get(hd.memberOfSalon);
    if (!salon) {
      ctx.report.drop('CoiffeurCoiffure', 'salon was not imported');
      continue;
    }
    const key = `${hd.memberOfSalon}:${hairstyleId}`;
    let service = salonServices.get(key);
    if (!service) {
      service = { id: uuid7At(at), price: minor, minutes: mins };
      salonServices.set(key, service);
      add(ctx, 'salon_services', {
        id: service.id,
        salon_id: salon.id,
        hairstyle_id: hairstyleId,
        price: minor,
        duration_minutes: mins,
      });
      ctx.report.guess(
        'salon offers a hairstyle only through a member: the first member price and duration became the salon default',
      );
    }
    add(ctx, 'salon_service_hairdressers', {
      service_id: service.id,
      hairdresser_id: hd.userId,
      price: minor,
      duration_minutes: mins,
    });
    ctx.report.keep('CoiffeurCoiffure');
  }

  // photos a hairdresser attached to a service go to their gallery
  const attached = await readAll<Record<string, any>>(
    ctx,
    `SELECT ic.id_coifr_coif AS offer, i.image_link AS url, i.created_date AS at
     FROM ImageCoiffure ic JOIN Image i ON i.id = ic.id_image`,
    'ImageCoiffure',
  );
  for (const a of attached) {
    const owner = offerOwner.get(a.offer);
    const fileId = ctx.files.idFor(a.url, asDate(a.at));
    if (!owner || !fileId) {
      ctx.report.drop('ImageCoiffure', 'its service was not imported');
      continue;
    }
    const key = `${owner}:${fileId}`;
    if (photoSeen.has(key)) {
      ctx.report.drop('ImageCoiffure', 'picture already in the gallery');
      continue;
    }
    photoSeen.add(key);
    add(ctx, 'hairdresser_photos', { hairdresser_id: owner, file_id: fileId });
    ctx.report.keep('ImageCoiffure');
  }
}
