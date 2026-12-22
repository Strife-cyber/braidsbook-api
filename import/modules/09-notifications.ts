import { add, asDate, type Ctx, readAll, text, uuid7At } from '../lib.js';

const KIND: Record<string, string> = {
  appointment_request: 'appointment_requested',
  apointment_request: 'appointment_requested',
  appointment_accepted: 'appointment_accepted',
  apointment_accepted: 'appointment_accepted',
  appointment_rejected: 'appointment_refused',
  apointment_rejected: 'appointment_refused',
  appointment_canceled: 'appointment_cancelled',
  apointment_canceled: 'appointment_cancelled',
  remind_appointment: 'appointment_reminder',
  remind_apointment: 'appointment_reminder',
  apointment_reminder: 'appointment_reminder',
  end_service: 'service_ended',
  broadcast_offer_received: 'offer_received',
  broadcast_offer_accepted: 'offer_accepted',
  broadcast_winner_confirmed: 'offer_chosen',
  broadcast_closed: 'search_closed',
  broadcast_no_candidates: 'search_closed',
};

async function importInbox(ctx: Ctx) {
  const rows = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM Notification',
    'Notification',
  );
  for (const n of rows) {
    const userId = ctx.ids.find('user', n.receiver_id);
    const reservationId = ctx.ids.find('reservation', n.reservation_id);
    const kind = KIND[n.type];
    if (!kind) ctx.report.drop('Notification', 'a kind the new app does not have');
    else if (!userId || !reservationId)
      ctx.report.drop('Notification', 'no booking or receiver to point at');
    else {
      const at = asDate(n.created_date) ?? new Date();
      add(ctx, 'notifications', {
        id: uuid7At(at),
        user_id: userId,
        kind,
        reservation_id: reservationId,
        created_at: at,
        read_at: n.is_read ? at : null,
      });
      ctx.report.keep('Notification');
    }
  }
}

/** One row per device of a user, and a push token belongs to one device only: latest wins. */
async function importDevices(ctx: Ctx) {
  const rows = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM User_devices ORDER BY last_updated DESC, id DESC',
    'User_devices',
  );
  const seen = new Set<string>();
  for (const d of rows) {
    const userId = ctx.ids.find('user', d.user_id);
    const token = text(d.device_token);
    const device = `${userId}:${text(d.device_id)}`;
    if (!userId || !token) ctx.report.drop('User_devices', 'no user or token');
    else if (seen.has(token) || seen.has(device))
      ctx.report.drop('User_devices', 'older row of the same device or token');
    else {
      seen.add(token).add(device);
      add(ctx, 'devices', {
        user_id: userId,
        device_id: text(d.device_id),
        platform: d.platform,
        push_token: token,
        updated_at: asDate(d.last_updated) ?? new Date(),
      });
      ctx.report.keep('User_devices');
    }
  }
}

async function importReminders(ctx: Ctx) {
  const table = 'ProfileCompletionReminder';
  const rows = await readAll<Record<string, any>>(ctx, `SELECT * FROM ${table}`, table);
  for (const r of rows) {
    const userId = ctx.ids.find('user', r.user_id);
    const last = asDate(r.last_sent_at);
    if (!userId || !last) ctx.report.drop(table, 'never sent, or user not found');
    else {
      add(ctx, 'profile_reminders', {
        user_id: userId,
        sent_count: r.reminder_count,
        last_sent_at: last,
      });
      ctx.report.keep(table);
    }
  }
}

export async function importNotifications(ctx: Ctx) {
  await importInbox(ctx);
  await importDevices(ctx);
  await importReminders(ctx);
}
