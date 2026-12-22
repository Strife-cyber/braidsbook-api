import { add, asDate, type Ctx, readAll, text, uuid7At } from '../lib.js';
import { hairdresserInfo, salonInfo } from './02-professionals.js';

async function importAnnouncements(ctx: Ctx) {
  const rows = await readAll<Record<string, any>>(ctx, 'SELECT * FROM Annonce', 'Annonce');
  for (const a of rows) {
    const at = asDate(a.created_date);
    const id = uuid7At(at);
    add(ctx, 'announcements', {
      id,
      title: text(a.title),
      body: text(a.content),
      closing_text: text(a.end_message),
      active: !!a.is_active,
      created_at: at ?? new Date(),
    });
    let urls: string[] = [];
    try {
      urls = JSON.parse(a.images ?? '[]');
    } catch {
      ctx.report.guess('announcement pictures unreadable: left out');
    }
    urls.filter(Boolean).forEach((url, position) => {
      add(ctx, 'announcement_images', {
        announcement_id: id,
        position,
        file_id: ctx.files.idFor(url, at),
      });
    });
    ctx.report.keep('Annonce');
  }
}

function audit(ctx: Ctx, at: Date | null, entry: Record<string, unknown>) {
  add(ctx, 'audit_log', { id: uuid7At(at), ...entry, created_at: at ?? new Date() });
}

async function importStatusHistory(ctx: Ctx) {
  const table = 'UserStatusHistory';
  const rows = await readAll<Record<string, any>>(ctx, `SELECT * FROM ${table}`, table);
  for (const h of rows) {
    const userId = ctx.ids.find('user', h.user_id);
    if (!userId) {
      ctx.report.drop(table, 'user not found');
      continue;
    }
    const at = asDate(h.changed_at);
    const byPenalty = h.changed_by === 'system-penalty-cron' && h.new_status === 'suspended';
    const what = byPenalty
      ? 'suspended_unanswered'
      : h.new_status === 'active'
        ? 'reactivated'
        : h.new_status;
    const until =
      at && h.suspension_days
        ? new Date(at.getTime() + h.suspension_days * 86_400_000).toISOString()
        : null;
    audit(ctx, at, {
      actor_id: ctx.ids.find('admin', h.changed_by) ?? ctx.ids.find('user', h.changed_by) ?? null,
      action: `user.${what}`,
      entity_type: 'user',
      entity_id: userId,
      details: { reason: text(h.change_reason), until },
    });
    ctx.report.keep(table);
  }
}

async function importRoleHistory(ctx: Ctx) {
  const table = 'RoleChangeHistory';
  const rows = await readAll<Record<string, any>>(ctx, `SELECT * FROM ${table}`, table);
  for (const h of rows) {
    const salon = salonInfo.get(h.salon_id);
    const member = hairdresserInfo.get(h.hairdresser_id);
    if (!salon || !member) {
      ctx.report.drop(table, 'salon or hairdresser not imported');
      continue;
    }
    audit(ctx, asDate(h.created_at), {
      actor_id: ctx.ids.find('user', h.changed_by) ?? null,
      action: 'salon.member_role_changed',
      entity_type: 'salon',
      entity_id: salon.id,
      details: {
        hairdresserId: member.userId,
        from: h.old_role,
        to: h.new_role,
        reason: text(h.reason),
      },
    });
    ctx.report.keep(table);
  }
}

async function one(ctx: Ctx, table: string): Promise<Record<string, any> | undefined> {
  const [row] = await readAll<Record<string, any>>(ctx, `SELECT * FROM ${table} LIMIT 1`, table);
  if (row) ctx.report.keep(table);
  return row;
}

/** The old configuration tables become settings, under the keys the API reads. */
async function importSettings(ctx: Ctx) {
  const set = (key: string, value: unknown) =>
    add(ctx, 'settings', { key, value, updated_by: null, updated_at: new Date() });

  const search = await one(ctx, 'BroadcastConfig');
  if (search) {
    set('reservation_search', {
      enabled: !!search.enabled,
      delayMinutes: search.delay_minutes,
      leadMinutes: search.lead_minutes,
      durationMinutes: search.broadcast_duration_minutes,
      startKm: search.radius_start_km,
      stepKm: search.radius_increment_km,
      maxKm: search.max_km,
      maxOpenOffers: search.max_open_offers,
      maxOpenPerHairdresser: search.max_open_per_hairdresser,
    });
    set('notification.quiet_hours', {
      startHour: Number(String(search.quiet_hours_start).slice(0, 2)),
      endHour: Number(String(search.quiet_hours_end).slice(0, 2)),
    });
  }
  const penalty = await one(ctx, 'PenaltyConfig');
  if (penalty)
    set('penalty.unanswered', {
      enabled: !!penalty.enabled,
      threshold: penalty.threshold,
      suspensionDays: penalty.suspension_days,
    });
  const booking = await one(ctx, 'ReservationConfig');
  if (booking) set('reservation.auto_complete_hours', booking.auto_finish_delay_hours);

  const rules = await readAll<Record<string, any>>(ctx, 'SELECT * FROM BonusRule', 'BonusRule');
  const points = (action: string) =>
    rules.find((r) => r.action === action && r.is_active)?.amount_points ?? 0;
  if (rules.length) {
    set('loyalty.points', {
      registration: points('registration'),
      booking: points('reservation'),
      review: points('notice'),
      referral_first_booking: points('sponsorship'),
    });
    ctx.report.keep('BonusRule', rules.length);
  }
}

export async function importAdministration(ctx: Ctx) {
  await importAnnouncements(ctx);
  await importStatusHistory(ctx);
  await importRoleHistory(ctx);
  await importSettings(ctx);
}
