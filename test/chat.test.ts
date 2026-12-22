import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { ReservationWriter } from '../src/booking/reservation-writer.service.js';
import { DB, type Db } from '../src/db/db.module.js';
import { removeUnusedFile } from '../src/files/file.service.js';
import { JobService } from '../src/jobs/jobs.service.js';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
beforeAll(async () => {
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Chatty braids');
});
afterAll(() => t.stop());

type As = NonNullable<Parameters<typeof t.call>[2]>;

// A booking made as the API makes it, with its chat.
async function chat(inSalon = false) {
  const pro = await t.fixtures.hairdresser({ firstName: 'Pro' });
  const salon = inSalon ? await t.fixtures.salon() : undefined;
  const clientId = await t.fixtures.user('client', 'Cleo', 'One');
  const reservation = await t.app.get<Db>(DB).transaction((tx) =>
    t.app.get(ReservationWriter).add(tx, {
      clientId,
      hairdresserId: pro.id,
      salonId: salon?.id ?? null,
      hairstyleId: braids,
      placeId: pro.placeId,
      startsAt: new Date('2030-01-07T09:00:00Z'),
      durationMinutes: 60,
      price: 4500,
      mode: 'pro_place',
      status: 'accepted',
    }),
  );
  const [row] = await t.sql`SELECT id FROM conversations WHERE reservation_id = ${reservation.id}`;
  const url = `chat/conversations/${row?.id}`;
  return {
    id: row?.id as string,
    url,
    reservationId: reservation.id,
    client: { userId: clientId, role: 'client' } as As,
    pro: { userId: pro.id, role: 'hairdresser' } as As,
    owner: { userId: salon?.ownerId ?? '', role: 'salon_owner' } as As,
    say: async (as: As, body: string) =>
      (await t.call('POST', `${url}/messages`, as, { body })).json(),
  };
}
const unread = async (as: As) => (await t.call('GET', 'chat/unread', as)).json().unreadCount;
const list = async (as: As) => (await t.call('GET', 'chat/conversations', as)).json();

test('a chat appears with its first message, latest first', async () => {
  const c = await chat();
  expect(await list(c.client)).toEqual({ items: [], total: 0, hasNext: false });
  const empty = (await t.call('GET', c.url, c.client)).json();
  expect(empty).toMatchObject({ id: c.id, lastMessage: null, unreadCount: 0 });

  await c.say(c.client, 'Hello');
  const second = await c.say(c.client, '  Are you there?  ');
  expect(second).toMatchObject({ body: 'Are you there?', senderId: c.client.userId });
  const { items, total } = await list(c.pro);
  expect(total).toBe(1);
  expect(items[0]).toMatchObject({
    id: c.id,
    reservation: {
      id: c.reservationId,
      status: 'accepted',
      startsAt: '2030-01-07T09:00:00.000Z',
      timezone: 'Europe/Paris',
      hairstyleName: 'Chatty braids',
    },
    lastMessage: second,
    unreadCount: 2,
  });
  const names = items[0].participants.map((person: { firstName: string }) => person.firstName);
  expect(names.toSorted()).toEqual(['Cleo', 'Pro']);
});

test('reading counts up to the message that was seen, and never goes back', async () => {
  const c = await chat();
  const [first, second] = [await c.say(c.client, 'one'), await c.say(c.client, 'two')];
  await t.sql`UPDATE messages SET sent_at = sent_at - interval '1 minute' WHERE id = ${first.id}`;
  const read = (lastMessageId: string, as = c.pro) =>
    t.call('PUT', `${c.url}/read`, as, { lastMessageId });
  expect([await unread(c.pro), await unread(c.client)]).toEqual([2, 0]);
  expect((await read(first.id)).statusCode).toBe(204);
  expect(await unread(c.pro)).toBe(1);
  await read(second.id);
  await read(first.id);
  expect(await unread(c.pro)).toBe(0);
  const { participants } = (await t.call('GET', c.url, c.client)).json();
  const pro = participants.find((person: { id: string }) => person.id === c.pro.userId);
  expect(pro.lastReadAt).toBe(second.sentAt);
  const elsewhere = await (await chat()).say(c.client, 'not theirs');
  expect(elsewhere.code).toBe('common.not_found');
  expect((await read(uuidv7())).statusCode).toBe(404);
});

test('older messages come page by page, also when sent at the same instant', async () => {
  const c = await chat();
  for (const body of ['1', '2', '3', '4', '5']) await c.say(c.client, body);
  await t.sql`UPDATE messages SET sent_at = '2029-01-01' WHERE conversation_id = ${c.id}`;
  const seen: string[] = [];
  let query = 'limit=2';
  for (let more = true; more; ) {
    const page = (await t.call('GET', `${c.url}/messages?${query}`, c.pro)).json();
    seen.push(...page.items.map((message: { body: string }) => message.body));
    query = `limit=2&before=${page.items.at(-1).id}`;
    more = page.hasNext;
  }
  expect(seen).toEqual(['5', '4', '3', '2', '1']);
});

test('removing a chat hides it for one person until someone writes again', async () => {
  const c = await chat();
  await c.say(c.client, 'hi');
  expect((await t.call('DELETE', c.url, c.pro)).statusCode).toBe(204);
  expect([(await list(c.pro)).total, await unread(c.pro)]).toEqual([0, 0]);
  expect((await list(c.client)).total).toBe(1);
  await c.say(c.client, 'again');
  expect((await list(c.pro)).total).toBe(1);
});

test('people delete their own messages only', async () => {
  const c = await chat();
  const { id } = await c.say(c.client, 'oops');
  const remove = async (as: As) => (await t.call('DELETE', `chat/messages/${id}`, as)).statusCode;
  expect([await remove(c.pro), await remove(c.client), await remove(c.client)]).toEqual([
    404, 204, 404,
  ]);
});

test('images and videos open only through links that expire, and go with the message', async () => {
  const c = await chat();
  const upload = async (mimeType: string, visibility = 'private', as = c.client) => {
    const body = { mimeType, sizeBytes: 5, visibility };
    const { fileId, uploadUrl } = (await t.call('POST', 'files/uploads', as, body)).json();
    const headers = { 'content-type': mimeType };
    expect((await fetch(uploadUrl, { method: 'PUT', body: 'hello', headers })).status).toBe(200);
    return fileId as string;
  };
  const send = (body: object) => t.call('POST', `${c.url}/messages`, c.client, body);
  const fileIds = [await upload('video/mp4'), await upload('image/jpeg')];
  const sent = await send({ fileIds });
  expect(sent.statusCode).toBe(201);
  expect(sent.json()).toMatchObject({
    body: '',
    attachments: [{ type: 'video' }, { type: 'image' }],
  });

  const { items } = (await t.call('GET', `${c.url}/messages`, c.pro)).json();
  const [video] = items[0].attachments;
  expect(video.id).toBe(fileIds[0]);
  expect(await (await fetch(video.url)).text()).toBe('hello');
  expect((await fetch(video.url.split('?')[0])).status).toBe(403);
  expect(new URL(video.url).pathname).toContain('/braidsbook-private/private/');
  expect((await list(c.pro)).items[0].lastMessage.attachments).toHaveLength(2);

  const refused = [
    await send({ fileIds: [await upload('image/png', 'public')] }),
    await send({ fileIds: [await upload('image/png', 'private', c.pro)] }),
    await t.call('POST', 'me/gallery', c.pro, {
      fileId: await upload('image/png', 'private', c.pro),
    }),
  ];
  expect(refused.map((res) => res.statusCode)).toEqual([404, 404, 404]);

  await t.call('DELETE', `chat/messages/${sent.json().id}`, c.client);
  const jobs = t.app.get(JobService);
  for (const fileId of fileIds) await jobs.run(removeUnusedFile, { fileId });
  expect((await fetch(video.url)).status).toBe(404);
});

test('the salon owner takes part in the chat of a salon booking', async () => {
  const c = await chat(true);
  await c.say(c.owner, 'Welcome to the salon');
  expect(await unread(c.client)).toBe(1);
  expect((await t.call('GET', c.url, c.pro)).json().participants).toHaveLength(3);
});

test('strangers, visitors and wrong input are refused', async () => {
  const [c, other] = [await chat(), await chat()];
  const { id } = await c.say(c.client, 'private');
  const calls = [
    ['GET', c.url, undefined],
    ['GET', `${c.url}/messages`, undefined],
    ['POST', `${c.url}/messages`, { body: 'let me in' }],
    ['PUT', `${c.url}/read`, { lastMessageId: id }],
    ['DELETE', c.url, undefined],
  ] as const;
  for (const [method, url, body] of calls) {
    expect((await t.call(method, url, other.client, body)).statusCode).toBe(404);
    expect((await t.call(method, url, undefined, body)).statusCode).toBe(401);
  }
  const admin = { userId: uuidv7(), role: 'admin' } as const;
  expect((await t.call('GET', 'chat/conversations', admin)).statusCode).toBe(403);
  for (const body of ['   ', 'x'.repeat(4001)]) {
    const res = await t.call('POST', `${c.url}/messages`, c.client, { body });
    expect(res.statusCode).toBe(422);
  }
  expect((await t.call('GET', `${c.url}/messages?before=x`, c.client)).statusCode).toBe(422);
});
