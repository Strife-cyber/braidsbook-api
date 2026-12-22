import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { decodeJwt, SignJWT } from 'jose';
import { GenericContainer, type StartedTestContainer, Wait } from 'testcontainers';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { Clock } from '../src/common/clock/clock.js';
import { loadEnv } from '../src/config/env.js';
import { JobService } from '../src/jobs/jobs.service.js';
import { stopRinging } from '../src/messaging/call.service.js';
import { pushCall } from '../src/messaging/call-push.service.js';
import { CallServer } from '../src/messaging/call-server.js';
import { type Push, PushSender } from '../src/notifications/push-sender.js';
import { FALLBACK_LIMITS } from '../src/rate-limit/rate-limit.policies.js';
import { LiveEvents } from '../src/realtime/live-events.js';
import { startChat } from './support/chat.js';
import { startTestApp } from './support/fixtures.js';

const KEY = 'braidsbook-dev';
const SECRET = 'local-livekit-secret-local-livekit-secret';

let livekit: StartedTestContainer;
let t: Awaited<ReturnType<typeof startTestApp>>;
let braids: string;
let sent: { userIds: string[]; event: string; payload: Record<string, unknown> }[] = [];
let pushes: { token: string; push: Push }[] = [];

beforeAll(async () => {
  livekit = await new GenericContainer('livekit/livekit-server:v1.14.1')
    .withCommand(['--dev', '--bind', '0.0.0.0', '--keys', `${KEY}: ${SECRET}`])
    .withExposedPorts(7880)
    .withWaitStrategy(Wait.forHttp('/', 7880))
    .start();
  process.env.LIVEKIT_URL = `ws://${livekit.getHost()}:${livekit.getMappedPort(7880)}`;
  t = await startTestApp();
  braids = await t.fixtures.hairstyle('Calling braids');
  vi.spyOn(t.app.get(LiveEvents), 'send').mockImplementation((userIds, event, payload) => {
    sent.push({ userIds: userIds.toSorted(), event, payload });
  });
  vi.spyOn(t.app.get(PushSender), 'send').mockImplementation(async (token, push) => {
    pushes.push({ token, push });
    return 'sent';
  });
});
afterAll(() => Promise.all([t?.stop(), livekit?.stop()]));
beforeEach(() => {
  sent = [];
  pushes = [];
});

type Chat = Awaited<ReturnType<typeof startChat>>;
type As = Chat['client'];

const start = (c: Chat, as = c.client, kind = 'audio') =>
  t.call('POST', `${c.url}/calls`, as, { kind });
const act = (as: As, id: string, action: string) =>
  t.call('POST', `chat/calls/${id}/${action}`, as);
const read = async (as: As, id: string) => (await t.call('GET', `chat/calls/${id}`, as)).json();
const isOpen = (id: string) => t.app.get(CallServer).isOpen(id);
const ended = () => sent.filter(({ event }) => event === 'call:ended').map((e) => e.payload.reason);
const later = (seconds: number) =>
  vi.spyOn(t.app.get(Clock), 'now').mockImplementation(() => new Date(Date.now() + seconds * 1000));

async function ring(c: Chat, as = c.client, kind = 'audio'): Promise<string> {
  const response = await start(c, as, kind);
  expect(response.statusCode).toBe(201);
  return response.json().call.id;
}

async function webhook(body: object, secret = SECRET, signed: object = body) {
  const sha256 = createHash('sha256').update(JSON.stringify(signed)).digest('base64');
  const token = await new SignJWT({ sha256 })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(KEY)
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(secret));
  const { statusCode } = await t.app.inject({
    method: 'POST',
    url: '/api/v2/webhooks/livekit',
    headers: { 'content-type': 'application/webhook+json', authorization: token },
    payload: JSON.stringify(body),
  });
  return statusCode;
}

test('a call rings, is answered and is hung up', async () => {
  const c = await startChat(t, braids);
  const response = await start(c, c.client, 'video');
  expect(response.statusCode).toBe(201);
  const { call, url, token } = response.json();
  expect(call).toMatchObject({
    conversationId: c.id,
    kind: 'video',
    status: 'ringing',
    caller: { id: c.client.userId, firstName: 'Cleo', avatarUrl: null },
    answeredAt: null,
    endedAt: null,
  });
  expect(url).toBe(process.env.LIVEKIT_URL);
  expect(sent).toEqual([{ userIds: [c.pro.userId], event: 'call:ringing', payload: call }]);
  expect(await isOpen(call.id)).toBe(true);

  const answer = await act(c.pro, call.id, 'answer');
  expect(answer.statusCode).toBe(200);
  expect(answer.json().call.status).toBe('in_progress');
  // LiveKit itself accepts both tokens, each for its own person.
  for (const [given, as] of [
    [token, c.client],
    [answer.json().token, c.pro],
  ]) {
    const http = url.replace('ws', 'http');
    expect((await fetch(`${http}/rtc/validate?access_token=${given}`)).status).toBe(200);
    expect(decodeJwt(given)).toMatchObject({ sub: as.userId, video: { room: call.id } });
  }
  expect((await act(c.pro, call.id, 'answer')).json().code).toBe('call.already_answered');

  expect((await act(c.client, call.id, 'end')).statusCode).toBe(204);
  expect((await act(c.pro, call.id, 'end')).statusCode).toBe(204);
  expect(ended()).toEqual(['hung_up']);
  expect((await read(c.pro, call.id)).status).toBe('finished');
  expect(await isOpen(call.id)).toBe(false);
});

test('an audio call gives no right to the camera', async () => {
  const c = await startChat(t, braids);
  const { token } = (await start(c)).json();
  expect(decodeJwt(token).video).toMatchObject({ canPublishSources: ['microphone'] });
});

test('refusing and giving up both leave a missed call', async () => {
  const c = await startChat(t, braids);
  const refused = await ring(c);
  await act(c.pro, refused, 'end');
  const givenUp = await ring(c, c.pro);
  await act(c.pro, givenUp, 'end');
  expect(ended()).toEqual(['declined', 'cancelled']);
  expect((await act(c.client, givenUp, 'answer')).json().code).toBe('call.ended');
  const page = (await t.call('GET', `${c.url}/calls?limit=1`, c.client)).json();
  expect(page).toMatchObject({ total: 2, hasNext: true, items: [{ id: givenUp }] });
  expect(page.items[0].status).toBe('missed');
});

test('nobody answers: the call stops, and an answered one does not', async () => {
  const c = await startChat(t, braids);
  const jobs = t.app.get(JobService);
  const first = await ring(c);
  await jobs.run(stopRinging, { callId: first });
  await jobs.run(stopRinging, { callId: first });
  expect(ended()).toEqual(['no_answer']);
  const second = await ring(c);
  await act(c.pro, second, 'answer');
  await jobs.run(stopRinging, { callId: second });
  expect((await read(c.pro, second)).status).toBe('in_progress');
});

test('a chat has one call at a time, also when both call at once', async () => {
  const c = await startChat(t, braids);
  const both = await Promise.all([start(c), start(c, c.pro)]);
  expect(both.map((response) => response.statusCode).toSorted()).toEqual([201, 409]);
  const refused = both.find((response) => response.statusCode === 409);
  expect(refused?.json().code).toBe('call.in_progress');
  const [row] = await t.sql`SELECT count(*)::int AS n FROM calls WHERE conversation_id = ${c.id}`;
  expect(row?.n).toBe(1);
});

test('a call whose end was never heard of does not block the chat', async () => {
  const c = await startChat(t, braids);
  const lost = await ring(c);
  await act(c.pro, lost, 'answer');
  expect((await start(c)).statusCode).toBe(409);
  await t.app.get(CallServer).close(lost);
  const unanswered = await ring(c);
  expect((await read(c.pro, lost)).status).toBe('finished');

  const clock = later(46);
  try {
    expect((await act(c.pro, unanswered, 'answer')).json().code).toBe('call.ended');
    await ring(c);
  } finally {
    clock.mockRestore();
  }
  expect((await read(c.pro, unanswered)).status).toBe('missed');
  expect(ended()).toEqual(['disconnected', 'no_answer']);
});

test('in a salon chat it rings for both, and one refusal does not stop it', async () => {
  const c = await startChat(t, braids, true);
  const id = await ring(c);
  expect(sent[0]?.userIds).toEqual([c.pro.userId, c.owner.userId].toSorted());
  await act(c.owner, id, 'end');
  expect(sent.at(-1)).toMatchObject({ userIds: [c.owner.userId], event: 'call:ended' });
  expect((await read(c.pro, id)).status).toBe('ringing');
  expect((await act(c.pro, id, 'answer')).statusCode).toBe(200);
});

test('phones ring, then show a missed call in the same place', async () => {
  const c = await startChat(t, braids);
  const device = { deviceId: uuidv7(), platform: 'android', pushToken: `pro-${c.id}` };
  expect((await t.call('PUT', 'me/devices', c.pro, device)).statusCode).toBe(204);
  const jobs = t.app.get(JobService);
  const callId = await ring(c, c.client, 'video');
  await jobs.run(pushCall, { callId, type: 'missed_call' });
  await jobs.run(pushCall, { callId, type: 'incoming_call' });
  await act(c.client, callId, 'end');
  await jobs.run(pushCall, { callId, type: 'incoming_call' });
  await jobs.run(pushCall, { callId, type: 'missed_call' });
  expect(pushes.map(({ push }) => [push.title, push.body, push.tag])).toEqual([
    ['Cleo', 'Appel vidéo entrant', callId],
    ['Cleo', 'Appel vidéo manqué', callId],
  ]);
  expect(pushes[0]?.push.data).toEqual({
    type: 'incoming_call',
    callId,
    conversationId: c.id,
    kind: 'video',
  });
  expect(pushes[0]?.push.ttlSeconds).toBeLessThanOrEqual(45);
});

test('LiveKit reports who left, and only LiveKit is believed', async () => {
  const c = await startChat(t, braids);
  const id = await ring(c);
  await act(c.pro, id, 'answer');
  const left = { event: 'participant_left', room: { name: id } };
  expect(await webhook(left, 'another-secret-another-secret-another')).toBe(401);
  expect(await webhook(left, SECRET, { event: 'something else' })).toBe(401);
  expect((await t.call('POST', 'webhooks/livekit', undefined, left)).statusCode).toBe(401);
  const again = { ...left, participant: { disconnectReason: 'DUPLICATE_IDENTITY' } };
  expect(await webhook(again)).toBe(204);
  expect(await webhook({ event: 'room_finished', room: { name: 'not ours' } })).toBe(204);
  expect((await read(c.pro, id)).status).toBe('in_progress');
  expect(await webhook(left)).toBe(204);
  expect((await read(c.pro, id)).status).toBe('finished');
  expect(ended()).toEqual(['disconnected']);
});

test('strangers, other roles and wrong input are refused', async () => {
  const c = await startChat(t, braids);
  const stranger = (await startChat(t, braids)).client;
  const admin = { userId: await t.fixtures.user('admin'), role: 'admin' } as As;
  const id = await ring(c);
  const status = async (as: As, method: 'GET' | 'POST', url: string, body?: object) =>
    (await t.call(method, url, as, body)).statusCode;
  for (const [as, code] of [
    [stranger, 404],
    [admin, 403],
  ] as const) {
    expect(await status(as, 'POST', `${c.url}/calls`, { kind: 'audio' })).toBe(code);
    expect(await status(as, 'GET', `${c.url}/calls`)).toBe(code);
    expect(await status(as, 'GET', `chat/calls/${id}`)).toBe(code);
    expect(await status(as, 'POST', `chat/calls/${id}/answer`)).toBe(code);
    expect(await status(as, 'POST', `chat/calls/${id}/end`)).toBe(code);
  }
  expect((await act(c.client, id, 'answer')).statusCode).toBe(403);
  expect((await start(c, c.client, 'fax')).statusCode).toBe(422);
  expect(await status(c.client, 'GET', `${c.url}/calls?limit=0`)).toBe(422);
  expect(await status(c.client, 'GET', `chat/calls/${uuidv7()}`)).toBe(404);
  expect(await status(c.client, 'POST', `chat/calls/${uuidv7()}/end`)).toBe(404);
});

test('without the call server nothing is saved and the reason is clear', async () => {
  const c = await startChat(t, braids);
  const broken = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('refused'));
  try {
    const response = await start(c);
    expect(response.statusCode).toBe(503);
    expect(response.json().code).toBe('call.unavailable');
  } finally {
    broken.mockRestore();
  }
  expect((await t.call('GET', `${c.url}/calls`, c.client)).json().total).toBe(0);
});

test('calling again and again is limited', async () => {
  const c = await startChat(t, braids);
  let last = 0;
  for (let i = 0; i <= FALLBACK_LIMITS.call.limit; i++) last = (await start(c)).statusCode;
  expect(last).toBe(429);
});

test('production needs its own call server', () => {
  const production = {
    ...process.env,
    NODE_ENV: 'production',
    FILES_PUBLIC_URL: 'https://files.example.com',
    LIVEKIT_URL: 'ws://localhost:7880',
  };
  expect(() => loadEnv(production)).toThrow(/LIVEKIT_URL/);
});
