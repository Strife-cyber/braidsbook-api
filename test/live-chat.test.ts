import 'reflect-metadata';
import { type AddressInfo, connect, createServer } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { ACCESS_TOKEN_SECONDS, AccessTokenService } from '../src/auth/access-token.service.js';
import { Clock } from '../src/common/clock/clock.js';
import { RedisService } from '../src/redis/redis.service.js';
import { startChat } from './support/chat.js';
import { claimsOf, startTestApp } from './support/fixtures.js';

type TestApp = Awaited<ReturnType<typeof startTestApp>>;
type Chat = Awaited<ReturnType<typeof startChat>>;

// Two API instances that share only the database and Redis.
let a: TestApp;
let b: TestApp;
let braids: string;
const sockets: Socket[] = [];

async function listening(): Promise<TestApp> {
  const t = await startTestApp();
  await t.app.listen(0, '127.0.0.1');
  return t;
}
beforeAll(async () => {
  [a, b] = await Promise.all([listening(), listening()]);
  braids = await a.fixtures.hairstyle('Live braids');
});
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.disconnect();
});
afterAll(() => Promise.all([a.stop(), b.stop()]));

const tokenFor = (t: TestApp, as: Chat['client']) =>
  t.app.get(AccessTokenService).sign({ userId: as.userId, ...claimsOf(as.role), language: 'fr' });

async function open(t: TestApp, auth: object | ((give: (data: object) => void) => void)) {
  const { port } = t.app.getHttpServer().address() as AddressInfo;
  const socket = io(`http://127.0.0.1:${port}`, {
    auth,
    path: '/api/v2/socket.io',
    transports: ['websocket'],
    forceNew: true,
    reconnectionDelay: 20,
  });
  sockets.push(socket);
  const got: [string, Record<string, unknown>][] = [];
  socket.onAny((event, payload) => got.push([event, payload]));
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return { socket, got };
}
const join = async (t: TestApp, as: Chat['client']) => open(t, { token: await tokenFor(t, as) });
const until = (check: () => boolean) => vi.waitUntil(check, { timeout: 5000, interval: 10 });

// Redis subscriptions are set up in the background after the start.
async function linked(from: TestApp, to: TestApp, chat: Chat) {
  const { got } = await join(to, chat.pro);
  await vi.waitUntil(
    async () => {
      await from.call('POST', `${chat.url}/messages`, chat.client, { body: 'ping' });
      return got.length > 0;
    },
    { timeout: 10_000, interval: 50 },
  );
}

test('messages, reads and deletions reach everyone in the chat, across instances', async () => {
  const chat = await startChat(a, braids);
  await linked(a, b, chat);
  const stranger = await startChat(a, braids);
  const [client, pro, other] = await Promise.all([
    join(a, chat.client),
    join(b, chat.pro),
    join(b, stranger.client),
  ]);
  const message = await chat.say(chat.client, 'Live!');
  await a.call('PUT', `${chat.url}/read`, chat.pro, { lastMessageId: message.id });
  await a.call('DELETE', `chat/messages/${message.id}`, chat.client);
  const expected = [
    ['chat:message', message],
    ['chat:read', { conversationId: chat.id, userId: chat.pro.userId, lastReadAt: message.sentAt }],
    ['chat:message-deleted', { conversationId: chat.id, messageId: message.id }],
  ];
  await until(() => client.got.length === 3 && pro.got.length === 3);
  expect(client.got).toEqual(expected);
  expect(pro.got).toEqual(expected);
  expect(other.got).toEqual([]);
});

test('typing is shown to the others, and strangers cannot fake it', async () => {
  const chat = await startChat(a, braids);
  await linked(a, b, chat);
  const stranger = await startChat(a, braids);
  const [client, pro, other] = await Promise.all([
    join(a, chat.client),
    join(b, chat.pro),
    join(a, stranger.client),
  ]);
  other.socket.emit('chat:typing', { conversationId: chat.id });
  other.socket.emit('chat:typing', 'nonsense');
  client.socket.emit('chat:typing', { conversationId: chat.id });
  client.socket.emit('chat:typing', { conversationId: chat.id });
  await until(() => pro.got.length > 0);
  await chat.say(chat.client, 'done typing');
  await until(() => pro.got.length > 1);
  expect(pro.got.map(([event]) => event)).toEqual(['chat:typing', 'chat:message']);
  expect(pro.got[0]?.[1]).toEqual({ conversationId: chat.id, userId: chat.client.userId });
  expect(client.got.map(([event]) => event)).toEqual(['chat:message']);
});

test('no token or a wrong one is refused', async () => {
  for (const auth of [{}, { token: 'nope' }, { token: 42 }]) {
    await expect(open(a, auth)).rejects.toThrow('auth.unauthenticated');
  }
});

test('when the token expires, the app comes back with a new one', async () => {
  const chat = await startChat(a, braids);
  const clock = a.app.get(Clock);
  const old = clock.now;
  clock.now = () => new Date(Date.now() - ACCESS_TOKEN_SECONDS * 1000 + 1500);
  const expiring = await tokenFor(a, chat.client);
  clock.now = old;
  const tokens = [expiring, await tokenFor(a, chat.client)];
  let asked = 0;
  const { socket } = await open(a, (give: (data: object) => void) => {
    give({ token: tokens[Math.min(asked++, 1)] });
  });
  await until(() => asked === 2 && socket.connected);
});

test('without Redis one instance still works, and links up when Redis comes', async () => {
  const redisUrl = new URL(process.env.REDIS_URL as string);
  const gate = createServer((incoming) => {
    const outgoing = connect(Number(redisUrl.port), redisUrl.hostname);
    incoming.pipe(outgoing).pipe(incoming);
    for (const side of [incoming, outgoing]) side.on('error', () => incoming.destroy());
  });
  const listen = (port: number) =>
    new Promise<number>((resolve) => {
      gate.listen(port, '127.0.0.1', () => resolve((gate.address() as AddressInfo).port));
    });
  const port = await listen(0);
  await new Promise((resolve) => gate.close(resolve));
  process.env.REDIS_URL = `redis://127.0.0.1:${port}`;
  const alone = await listening();
  process.env.REDIS_URL = redisUrl.href;
  try {
    const chat = await startChat(alone, braids);
    const { got } = await join(alone, chat.pro);
    expect(alone.app.get(RedisService).isReady).toBe(false);
    await chat.say(chat.client, 'No Redis');
    await until(() => got.length === 1);
    await listen(port);
    await linked(a, alone, chat);
    await linked(alone, a, chat);
  } finally {
    await alone.stop();
    gate.close();
  }
});
