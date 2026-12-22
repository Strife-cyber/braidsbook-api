import { add, asDate, type Ctx, readAll, text, uuid7At } from '../lib.js';

export async function importMessaging(ctx: Ctx) {
  const conversations = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM Conversation',
    'Conversation',
  );
  for (const c of conversations) {
    const reservationId = ctx.ids.find('reservation', c.reservation_id);
    if (!reservationId) {
      ctx.report.drop('Conversation', 'its booking was not imported');
      continue;
    }
    add(ctx, 'conversations', {
      id: ctx.ids.make('conversation', c.id, asDate(c.created_at)),
      reservation_id: reservationId,
      created_at: asDate(c.created_at) ?? new Date(),
    });
    ctx.report.keep('Conversation');
  }

  const participants = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM ConversationParticipant',
    'ConversationParticipant',
  );
  for (const p of participants) {
    const conversationId = ctx.ids.find('conversation', p.conversation_id);
    const userId = ctx.ids.find('user', p.user_id);
    if (!conversationId || !userId) {
      ctx.report.drop('ConversationParticipant', 'its conversation or user was not imported');
      continue;
    }
    add(ctx, 'conversation_participants', {
      conversation_id: conversationId,
      user_id: userId,
      last_read_at: asDate(p.last_read_at),
      hidden: !!p.conversation_deleted,
    });
    ctx.report.keep('ConversationParticipant');
  }

  const messages = await readAll<Record<string, any>>(
    ctx,
    'SELECT * FROM Message ORDER BY id',
    'Message',
  );
  for (const m of messages) {
    const conversationId = ctx.ids.find('conversation', m.conversation_id);
    const senderId = ctx.ids.find('user', m.sender_id);
    if (!conversationId || !senderId || m.type === 'system') {
      ctx.report.drop('Message', 'conversation not imported, or a system line');
      continue;
    }
    const at = asDate(m.created_at) ?? new Date();
    const id = uuid7At(at);
    const fileId = m.type === 'image' ? ctx.files.idFor(m.content, at) : null;
    add(ctx, 'messages', {
      id,
      conversation_id: conversationId,
      sender_id: senderId,
      body: fileId ? '' : text(m.content),
      sent_at: at,
    });
    if (fileId) add(ctx, 'message_attachments', { message_id: id, position: 0, file_id: fileId });
    ctx.report.keep('Message');
  }
}
