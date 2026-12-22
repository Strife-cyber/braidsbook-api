import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';
import { Clock } from '../common/clock/clock.js';
import { AppError } from '../common/errors/app-error.js';
import type { Env } from '../config/env.js';
import { ENV } from '../db/db.module.js';

// Long enough to enter; LiveKit renews the token itself for those who are inside.
const JOIN_SECONDS = 600;
const REQUEST_SECONDS = 60;
const TIMEOUT_MS = 5000;
// A room closes this long after it was made or left, if nobody is inside.
const EMPTY_SECONDS = 60;
const LEFT_SECONDS = 20;

const roomsSchema = z.object({ rooms: z.array(z.object({ name: z.string() })).default([]) });
const eventSchema = z.object({
  event: z.string(),
  room: z.object({ name: z.string() }).optional(),
  participant: z.object({ disconnectReason: z.string().optional() }).optional(),
});
export type CallServerEvent = z.infer<typeof eventSchema>;

// The LiveKit server, which carries sound and picture. Each call is a room named after its id.
@Injectable()
export class CallServer {
  private readonly logger = new Logger(CallServer.name);
  private readonly secret: Uint8Array;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly clock: Clock,
  ) {
    this.secret = new TextEncoder().encode(env.LIVEKIT_API_SECRET);
  }

  async open(callId: string): Promise<void> {
    await this.request(
      'CreateRoom',
      { roomCreate: true },
      {
        name: callId,
        emptyTimeout: EMPTY_SECONDS,
        departureTimeout: LEFT_SECONDS,
        maxParticipants: 2,
      },
    );
  }

  async isOpen(callId: string): Promise<boolean> {
    const found = await this.request('ListRooms', { roomList: true }, { names: [callId] });
    return roomsSchema.parse(found).rooms.length > 0;
  }

  // Puts everyone out. A failure is harmless: the room closes by itself once it is empty.
  async close(callId: string): Promise<void> {
    await this.request('DeleteRoom', { roomCreate: true }, { room: callId }).catch(() => undefined);
  }

  async access(callId: string, userId: string, kind: 'audio' | 'video') {
    const token = await this.sign(
      {
        room: callId,
        roomJoin: true,
        canPublish: true,
        canSubscribe: true,
        canPublishData: false,
        canPublishSources: kind === 'video' ? ['microphone', 'camera'] : ['microphone'],
      },
      JOIN_SECONDS,
      userId,
    );
    return { url: this.env.LIVEKIT_URL, token };
  }

  // LiveKit signs a hash of the body with our secret; anything else is refused.
  async readEvent(body: string, authorization: string | undefined): Promise<CallServerEvent> {
    const token = authorization?.replace(/^Bearer /, '') ?? '';
    const verified = await jwtVerify(token, this.secret, {
      issuer: this.env.LIVEKIT_API_KEY,
      algorithms: ['HS256'],
      currentDate: this.clock.now(),
      clockTolerance: 10,
    }).catch(() => undefined);
    const hash = createHash('sha256').update(body).digest('base64');
    if (verified?.payload.sha256 !== hash) throw new AppError('auth.unauthenticated');
    return eventSchema.parse(JSON.parse(body));
  }

  private async sign(video: object, seconds: number, userId?: string): Promise<string> {
    const now = Math.floor(this.clock.now().getTime() / 1000);
    const jwt = new SignJWT({ video })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(this.env.LIVEKIT_API_KEY)
      .setNotBefore(now - 10)
      .setExpirationTime(now + seconds);
    if (userId) jwt.setSubject(userId);
    return jwt.sign(this.secret);
  }

  private async request(method: string, grant: object, body: object): Promise<unknown> {
    try {
      const base = this.env.LIVEKIT_URL.replace(/^ws/, 'http').replace(/\/$/, '');
      const response = await fetch(`${base}/twirp/livekit.RoomService/${method}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${await this.sign(grant, REQUEST_SECONDS)}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      this.logger.warn(`LiveKit did not answer ${method}: ${String(error)}`);
      throw new AppError('call.unavailable');
    }
  }
}
