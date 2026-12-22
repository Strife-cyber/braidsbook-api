import { add, asDate, type Ctx, orNull, readAll, text } from '../lib.js';
import { hairdresserInfo } from './02-professionals.js';

interface Booking {
  id: string;
  clientId: string;
  offer: number;
  startsAt: Date;
}

/** Completed bookings by "client:offer", newest first. An old review names no booking. */
async function completedBookings(ctx: Ctx): Promise<Map<string, Booking[]>> {
  const completed = new Map(
    (ctx.batch.get('reservations') ?? [])
      .filter((r) => r.status === 'completed')
      .map((r) => [r.id as string, r]),
  );
  const [rows] = await ctx.my.query('SELECT id, id_coif FROM Reservation');
  const byKey = new Map<string, Booking[]>();
  for (const r of rows as { id: number; id_coif: number }[]) {
    const id = ctx.ids.find('reservation', r.id);
    const row = id ? completed.get(id) : undefined;
    if (!id || !row) continue;
    const booking = {
      id,
      clientId: row.client_id as string,
      offer: r.id_coif,
      startsAt: row.starts_at as Date,
    };
    const key = `${booking.clientId}:${booking.offer}`;
    byKey.set(
      key,
      [...(byKey.get(key) ?? []), booking].sort((a, b) => +b.startsAt - +a.startsAt),
    );
  }
  return byKey;
}

async function importReviews(ctx: Ctx) {
  const table = 'NoteCommentaireCoiffure';
  const bookings = await completedBookings(ctx);
  const rows = await readAll<Record<string, any>>(
    ctx,
    `SELECT n.*, o.id_coifr FROM ${table} n
     LEFT JOIN CoiffeurCoiffure o ON o.id = n.id_coif ORDER BY n.created_date DESC, n.id DESC`,
    table,
  );
  const used = new Set<string>();
  for (const n of rows) {
    const clientId = ctx.ids.find('client', n.id_client);
    const rating = Math.round(Number(n.note));
    const at = asDate(n.created_date) ?? new Date();
    const free = (bookings.get(`${clientId}:${n.id_coif}`) ?? []).filter((b) => !used.has(b.id));
    // The booking just before the review, else the closest one there is.
    const booking = free.find((b) => b.startsAt <= at) ?? free.at(-1);
    if (rating < 1 || rating > 5) ctx.report.drop(table, 'rating outside 1 to 5');
    else if (!booking) ctx.report.drop(table, 'no completed booking left to attach it to');
    else {
      used.add(booking.id);
      add(ctx, 'reviews', {
        reservation_id: booking.id,
        rating,
        comment: text(n.commentaire),
        created_at: at,
      });
      const owner = hairdresserInfo.get(n.id_coifr)?.userId;
      if (orNull(n.reply) && owner) {
        add(ctx, 'review_replies', {
          review_id: booking.id,
          replied_by: owner,
          body: text(n.reply),
          replied_at: asDate(n.reply_created_at) ?? at,
        });
      }
      ctx.report.keep(table);
    }
  }
}

/** Client.fav_list holds user ids of hairdressers, separated by commas. */
async function importFavorites(ctx: Ctx) {
  const table = 'Client (favourites)';
  const rows = await readAll<{ id: number; fav_list: string | null }>(
    ctx,
    "SELECT id, fav_list FROM Client WHERE fav_list IS NOT NULL AND fav_list <> ''",
    table,
  );
  const pros = new Set((ctx.batch.get('hairdressers') ?? []).map((h) => h.user_id));
  const seen = new Set<string>();
  for (const c of rows) {
    const userId = ctx.ids.find('client', c.id);
    for (const old of String(c.fav_list).split(',')) {
      const hairdresserId = ctx.ids.find('user', Number(old));
      if (!userId || !hairdresserId || !pros.has(hairdresserId)) {
        ctx.report.guess('favourite of someone who is not an imported hairdresser: left out');
        continue;
      }
      const key = `${userId}:${hairdresserId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      add(ctx, 'hairdresser_favorites', { user_id: userId, hairdresser_id: hairdresserId });
    }
    ctx.report.keep(table);
  }
}

export async function importFeedback(ctx: Ctx) {
  await importReviews(ctx);
  await importFavorites(ctx);
}
