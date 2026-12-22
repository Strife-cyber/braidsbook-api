import { Injectable, Logger } from '@nestjs/common';
import { getMessaging } from 'firebase-admin/messaging';
import { Clock } from '../common/clock/clock.js';
import { FirebaseApp } from '../firebase/firebase-app.js';

export type Push = {
  title: string;
  body: string;
  // Tells the app what to open. Phones receive strings only.
  data: Record<string, string>;
  // A later push with the same tag replaces the earlier one on the phone.
  tag: string;
  ttlSeconds: number;
};
export type PushResult = 'sent' | 'dead_token';

export abstract class PushSender {
  // Throws when it is worth trying again.
  abstract send(token: string, push: Push): Promise<PushResult>;
}

const DEAD_TOKEN = [
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
];

@Injectable()
export class FirebasePushSender extends PushSender {
  constructor(
    private readonly firebase: FirebaseApp,
    private readonly clock: Clock,
  ) {
    super();
  }

  async send(token: string, { title, body, data, tag, ttlSeconds }: Push): Promise<PushResult> {
    try {
      await getMessaging(this.firebase.get()).send({
        token,
        notification: { title, body },
        data,
        android: {
          priority: 'high',
          ttl: ttlSeconds * 1000,
          collapseKey: tag,
          notification: { sound: 'default', tag },
        },
        apns: {
          headers: {
            'apns-collapse-id': tag,
            'apns-expiration': String(Math.floor(this.clock.now().getTime() / 1000) + ttlSeconds),
          },
          payload: { aps: { sound: 'default', threadId: tag } },
        },
      });
      return 'sent';
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? String(error.code) : '';
      if (DEAD_TOKEN.includes(code)) return 'dead_token';
      throw error;
    }
  }
}

// Development stand-in without a Firebase key: prints the push instead of sending it.
@Injectable()
export class ConsolePushSender extends PushSender {
  private readonly logger = new Logger('Push');

  async send(_token: string, push: Push): Promise<PushResult> {
    this.logger.log(`${push.title}: ${push.body}`);
    return 'sent';
  }
}
