import { add, type Ctx, readAll } from '../lib.js';
import { hairdresserInfo, salonInfo } from './02-professionals.js';

// Hairdressers count days from Sunday (0), salons from Monday (0): checked in the old backend code.
const FROM_SUNDAY = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const FROM_MONDAY = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const hhmm = (t: unknown) => String(t).slice(0, 5);
const day = (d: Date) => d.toISOString().slice(0, 10);

/** Module 5: weekly hours of hairdressers and salons, and one-off available dates. */
export async function importAvailability(ctx: Ctx) {
  const today = day(new Date());

  // ---- hairdresser weekly hours: only the active configuration -------------------------------
  const weekly = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM DisponibiliteWeeklyConfig ORDER BY id_coifr, day_of_week, h_debut',
    'DisponibiliteWeeklyConfig',
  );
  const weeklySeen = new Set<string>();
  for (const w of weekly) {
    const hd = hairdresserInfo.get(w.id_coifr);
    if (!hd) {
      ctx.report.drop('DisponibiliteWeeklyConfig', 'hairdresser has no imported profile');
      continue;
    }
    if (!w.active) {
      ctx.report.drop('DisponibiliteWeeklyConfig', 'inactive (replaced) configuration');
      continue;
    }
    const start = hhmm(w.h_debut);
    const key = `${hd.calendarId}:${w.day_of_week}:${start}`;
    if (weeklySeen.has(key) || start >= hhmm(w.h_fin)) {
      ctx.report.drop('DisponibiliteWeeklyConfig', 'duplicate or empty time range');
      continue;
    }
    weeklySeen.add(key);
    add(ctx, 'calendar_weekly_hours', {
      calendar_id: hd.calendarId,
      weekday: FROM_SUNDAY[w.day_of_week],
      start_time: start,
      end_time: hhmm(w.h_fin),
    });
    ctx.report.keep('DisponibiliteWeeklyConfig');
  }

  // ---- hairdresser dated availability: future dates only, as special hours -------------------
  const dated = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM Disponibilite ORDER BY id_coifr, date_dispo, h_debut',
    'Disponibilite',
  );
  const datedSeen = new Set<string>();
  for (const d of dated) {
    const hd = hairdresserInfo.get(d.id_coifr);
    const date = day(d.date_dispo);
    if (!hd) ctx.report.drop('Disponibilite', 'hairdresser has no imported profile');
    else if (d.etat !== 'actif') ctx.report.drop('Disponibilite', 'deleted slot');
    else if (date < today) ctx.report.drop('Disponibilite', 'date already past');
    else if (hhmm(d.h_debut) >= hhmm(d.h_fin)) {
      ctx.report.drop('Disponibilite', 'end not after start');
    } else {
      const key = `${hd.calendarId}:${date}:${hhmm(d.h_debut)}`;
      if (datedSeen.has(key)) {
        ctx.report.drop('Disponibilite', 'same date and start twice');
        continue;
      }
      datedSeen.add(key);
      add(ctx, 'calendar_special_hours', {
        calendar_id: hd.calendarId,
        on_date: date,
        start_time: hhmm(d.h_debut),
        end_time: hhmm(d.h_fin),
      });
      ctx.report.keep('Disponibilite');
    }
  }

  // ---- salon opening hours -------------------------------------------------------------------
  const opening = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM SalonOpeningHours ORDER BY salon_id, day_of_week',
    'SalonOpeningHours',
  );
  const salonSeen = new Set<string>();
  for (const o of opening) {
    const salon = salonInfo.get(o.salon_id);
    if (!salon) {
      ctx.report.drop('SalonOpeningHours', 'salon was not imported');
      continue;
    }
    if (o.is_closed) {
      ctx.report.drop('SalonOpeningHours', 'closed day: no row means closed');
      continue;
    }
    let slots: { start: string; end: string }[] = [];
    try {
      const parsed = o.slots ? JSON.parse(o.slots) : [];
      slots = parsed.map((s: any) => ({ start: s.opening_time, end: s.closing_time }));
    } catch {
      slots = [];
    }
    if (!slots.length && o.opening_time && o.closing_time) {
      slots = [{ start: hhmm(o.opening_time), end: hhmm(o.closing_time) }];
    }
    let kept = false;
    for (const s of slots) {
      const key = `${salon.calendarId}:${o.day_of_week}:${s.start}`;
      if (salonSeen.has(key) || !s.start || !s.end || s.start >= s.end) continue;
      salonSeen.add(key);
      add(ctx, 'calendar_weekly_hours', {
        calendar_id: salon.calendarId,
        weekday: FROM_MONDAY[o.day_of_week],
        start_time: s.start,
        end_time: s.end,
      });
      kept = true;
    }
    if (kept) ctx.report.keep('SalonOpeningHours');
    else ctx.report.drop('SalonOpeningHours', 'open but no usable hours');
  }

  // ---- salon dates that differ from the weekly hours ------------------------------------------
  const overrides = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM OpeningHourOverride ORDER BY salon_id, specific_date',
    'OpeningHourOverride',
  );
  for (const o of overrides) {
    const salon = salonInfo.get(o.salon_id);
    const date = day(o.specific_date);
    if (!salon) ctx.report.drop('OpeningHourOverride', 'salon was not imported');
    else if (date < today) ctx.report.drop('OpeningHourOverride', 'date already past');
    else if (o.is_closed) {
      add(ctx, 'calendar_days_off', {
        calendar_id: salon.calendarId,
        on_date: date,
        label: o.label ?? '',
      });
      ctx.report.keep('OpeningHourOverride');
    } else {
      const slots: { opening_time: string; closing_time: string }[] = JSON.parse(o.slots ?? '[]');
      for (const sl of slots) {
        add(ctx, 'calendar_special_hours', {
          calendar_id: salon.calendarId,
          on_date: date,
          start_time: sl.opening_time,
          end_time: sl.closing_time,
        });
      }
      ctx.report.keep('OpeningHourOverride');
    }
  }

  // empty on staging; read so the report shows it
  await readAll(ctx, 'SELECT * FROM TimeOff', 'TimeOff');
}
