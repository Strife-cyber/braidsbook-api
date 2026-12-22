import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, gt, inArray, isNull, ne, or, type SQL, sql } from 'drizzle-orm';
import { AppError } from '../common/errors/app-error.js';
import { FileUrls } from '../common/files/file-urls.js';
import { makePage, type PaginationQuery } from '../common/pagination/pagination.js';
import { DB, type Db } from '../db/db.module.js';
import {
  conversationParticipants,
  conversations,
  files,
  hairstyles,
  messages,
  places,
  reservations,
  userProfiles,
} from '../db/schema/index.js';
import type { Conversation, ConversationPageDto } from './chat.contracts.js';
import { MessagePresenter } from './message-presenter.service.js';

const isUnread = (userId: string) =>
  and(
    ne(messages.senderId, userId),
    or(
      isNull(conversationParticipants.lastReadAt),
      gt(messages.sentAt, conversationParticipants.lastReadAt),
    ),
  );

// Every query starts from the caller's own participation, so nobody else's chat can come back.
@Injectable()
export class ConversationReader {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly fileUrls: FileUrls,
    private readonly presenter: MessagePresenter,
  ) {}

  // Latest first. A chat nobody wrote in yet is reached through its reservation.
  async list(userId: string, page: PaginationQuery): Promise<ConversationPageDto> {
    const where = and(
      eq(conversationParticipants.userId, userId),
      eq(conversationParticipants.hidden, false),
      sql`EXISTS ${this.db
        .select({ one: sql`1` })
        .from(messages)
        .where(eq(messages.conversationId, conversationParticipants.conversationId))}`,
    );
    const [items, [counted]] = await Promise.all([
      this.read(userId, where, page),
      this.db.select({ total: count() }).from(conversationParticipants).where(where),
    ]);
    return makePage(items, counted?.total ?? 0, page);
  }

  async one(userId: string, conversationId: string): Promise<Conversation> {
    const where = and(
      eq(conversationParticipants.userId, userId),
      eq(conversationParticipants.conversationId, conversationId),
    );
    const [found] = await this.read(userId, where, { offset: 0, limit: 1 });
    if (!found) throw new AppError('common.not_found');
    return found;
  }

  async unread(userId: string): Promise<number> {
    const [row] = await this.db
      .select({ total: count() })
      .from(conversationParticipants)
      .innerJoin(messages, eq(messages.conversationId, conversationParticipants.conversationId))
      .where(
        and(
          eq(conversationParticipants.userId, userId),
          eq(conversationParticipants.hidden, false),
          isUnread(userId),
        ),
      );
    return row?.total ?? 0;
  }

  private async read(
    userId: string,
    where: SQL | undefined,
    page: PaginationQuery,
  ): Promise<Conversation[]> {
    const last = this.db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, conversations.id))
      .orderBy(desc(messages.sentAt), desc(messages.id))
      .limit(1)
      .as('last_message');
    const unread = this.db
      .select({ total: count() })
      .from(messages)
      .where(and(eq(messages.conversationId, conversations.id), isUnread(userId)));
    const rows = await this.db
      .select({
        id: conversations.id,
        createdAt: conversations.createdAt,
        reservation: {
          id: reservations.id,
          status: reservations.status,
          startsAt: reservations.startsAt,
          timezone: places.timezone,
          hairstyleName: hairstyles.name,
        },
        last: {
          id: last.id,
          conversationId: last.conversationId,
          senderId: last.senderId,
          body: last.body,
          sentAt: last.sentAt,
        },
        unreadCount: sql<number>`(${unread})::int`,
      })
      .from(conversationParticipants)
      .innerJoin(conversations, eq(conversations.id, conversationParticipants.conversationId))
      .innerJoin(reservations, eq(reservations.id, conversations.reservationId))
      .innerJoin(places, eq(places.id, reservations.placeId))
      .innerJoin(hairstyles, eq(hairstyles.id, reservations.hairstyleId))
      .leftJoinLateral(last, sql`true`)
      .where(where)
      .orderBy(sql`${last.sentAt} DESC NULLS LAST`, desc(conversations.id))
      .offset(page.offset)
      .limit(page.limit);
    const [people, lastMessages] = await Promise.all([
      this.people(rows.map((row) => row.id)),
      this.presenter.present(rows.flatMap((row) => row.last ?? [])),
    ]);
    return rows.map(({ last: _, ...row }) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      reservation: { ...row.reservation, startsAt: row.reservation.startsAt.toISOString() },
      participants: people.get(row.id) ?? [],
      lastMessage: lastMessages.find((message) => message.conversationId === row.id) ?? null,
    }));
  }

  private async people(ids: string[]): Promise<Map<string, Conversation['participants']>> {
    const people = new Map<string, Conversation['participants']>();
    if (ids.length === 0) return people;
    const rows = await this.db
      .select({
        conversationId: conversationParticipants.conversationId,
        lastReadAt: conversationParticipants.lastReadAt,
        id: userProfiles.userId,
        firstName: userProfiles.firstName,
        lastName: userProfiles.lastName,
        avatarKey: files.storageKey,
      })
      .from(conversationParticipants)
      .innerJoin(userProfiles, eq(userProfiles.userId, conversationParticipants.userId))
      .leftJoin(files, eq(files.id, userProfiles.avatarFileId))
      .where(inArray(conversationParticipants.conversationId, ids))
      .orderBy(asc(userProfiles.userId));
    for (const { conversationId, avatarKey, lastReadAt, ...person } of rows) {
      const list = people.get(conversationId) ?? [];
      list.push({
        ...person,
        avatarUrl: avatarKey ? this.fileUrls.publicUrl(avatarKey) : null,
        lastReadAt: lastReadAt?.toISOString() ?? null,
      });
      people.set(conversationId, list);
    }
    return people;
  }
}
