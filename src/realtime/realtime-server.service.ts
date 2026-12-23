import type { Server as HttpServer } from 'node:http';
import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { createAdapter } from '@socket.io/redis-adapter';
import { Server, type Socket } from 'socket.io';
import { AccessTokenService } from '../auth/access-token.service.js';
import { Clock } from '../common/clock/clock.js';
import type { Env } from '../config/env.js';
import { ENV } from '../db/db.module.js';
import { RedisService } from '../redis/redis.service.js';
import { LiveEvents } from './live-events.js';

const MAX_MESSAGE_BYTES = 10_000;
const MIN_GAP_MS = 1000;
const roomOf = (userId: string) => `user:${userId}`;

// One connection per device, in a room per person. Redis carries the events to the other API
// instances; without it, people connected to the same instance still get them.
@Injectable()
export class RealtimeServer implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(RealtimeServer.name);
  private io: Server | undefined;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly host: HttpAdapterHost,
    private readonly tokens: AccessTokenService,
    private readonly redis: RedisService,
    private readonly events: LiveEvents,
    private readonly clock: Clock,
  ) {}

  onApplicationBootstrap(): void {
    const http: HttpServer = this.host.httpAdapter.getHttpServer();
    const io = new Server(http, {
      // Under the API prefix, so one proxy rule serves both.
      path: '/api/v2/socket.io',
      serveClient: false,
      maxHttpBufferSize: MAX_MESSAGE_BYTES,
      cors: { origin: this.env.WEB_ORIGINS },
      adapter: this.adapter(),
    });
    io.use((socket, next) => {
      this.signIn(socket).then(
        (known) => next(known ? undefined : new Error('auth.unauthenticated')),
        () => next(new Error('common.internal')),
      );
    });
    io.on('connection', (socket) => this.welcome(socket));
    this.events.connect((userIds, event, payload) => {
      io.to(userIds.map(roomOf)).emit(event, payload);
    });
    this.io = io;
  }

  // Before the HTTP server closes: it waits for open connections.
  beforeApplicationShutdown(): void {
    this.io?.disconnectSockets(true);
    this.io?.engine.close();
  }

  private async signIn(socket: Socket): Promise<boolean> {
    const token: unknown = socket.handshake.auth.token;
    if (typeof token !== 'string') return false;
    const user = await this.tokens.verify(token);
    if (!user) return false;
    socket.data.userId = user.userId;
    socket.data.expiresAt = this.tokens.expiryOf(token);
    return true;
  }

  private welcome(socket: Socket): void {
    const userId: string = socket.data.userId;
    void socket.join(roomOf(userId));
    // Closing the transport, not the session, makes the app reconnect by itself with a fresh token.
    const left = socket.data.expiresAt.getTime() - this.clock.now().getTime();
    const expiry = setTimeout(() => socket.conn.close(), Math.max(left, 0));
    socket.on('disconnect', () => clearTimeout(expiry));
    for (const [event, listener] of this.events.listeners) {
      let last = 0;
      socket.on(event, (data: unknown) => {
        const now = performance.now();
        if (last > 0 && now - last < MIN_GAP_MS) return;
        last = now;
        listener(userId, data).catch((error: unknown) => {
          this.logger.error(`Could not handle ${event} from user ${userId}`, error);
        });
      });
    }
  }

  // The adapter ignores the promises Redis gives back, and one unhandled failure stops the
  // process. A lost live event is fine, so failures end here; RedisService reports the outage.
  private adapter() {
    const publisher = this.redis.client;
    const subscriber = this.redis.openSubscriber();
    const ignore = (result: Promise<unknown>) => void result.catch(() => undefined);
    const noListener = { on: () => undefined, off: () => undefined };
    type Listen = Parameters<typeof subscriber.pSubscribe<true>>;
    type Stop = Parameters<typeof subscriber.pUnsubscribe<true>>;
    return createAdapter(
      {
        ...noListener,
        pSubscribe: () => undefined,
        publish: (channel: string, data: string | Buffer) =>
          ignore(publisher.publish(channel, data)),
      },
      {
        ...noListener,
        pSubscribe: (...args: Listen) => ignore(subscriber.pSubscribe(...args)),
        subscribe: (...args: Listen) => ignore(subscriber.subscribe(...args)),
        pUnsubscribe: (...args: Stop) => ignore(subscriber.pUnsubscribe(...args)),
        unsubscribe: (...args: Stop) => ignore(subscriber.unsubscribe(...args)),
      },
      { key: this.redis.key('live') },
    );
  }
}
