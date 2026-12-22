import { eq } from 'drizzle-orm';
import type { Db } from '../db/db.module.js';
import { conversationParticipants } from '../db/schema/index.js';
import type { Tx } from '../db/tx.js';

export async function peopleOf(db: Db | Tx, conversationId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: conversationParticipants.userId })
    .from(conversationParticipants)
    .where(eq(conversationParticipants.conversationId, conversationId));
  return rows.map((row) => row.userId);
}
