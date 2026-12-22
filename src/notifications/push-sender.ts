import { Injectable, Logger } from '@nestjs/common';
import { getMessaging } from 'firebase-admin/messaging';
import { Clock } from '../common/clock/clock.js';
import { FirebaseApp } from '../firebase/firebase-app.js';

export type Push = {
  title: string;
  body: string;
  // A public picture. Phones that cannot load it show the text alone.
  imageUrl: string | null;
  // Tells the app what to open. Phones receive strings only.
  data: Record<string, string>;
  // A later push with the same tag replaces the earlier one on the phone.
  tag: string;
  ttlSeconds: number;
};
export type PushResult = 'sent' | 'dead_token' | 'refused';

export abstract class PushSender {
  // Throws when it is worth trying again.
  abstract send(token: string, push: Push): Promise<PushResult>;
}

// Both belong to the app: its high-importance Android channel and its main colour.
const CHANNEL = 'basic_channel';
const COLOR = '#BC6C25';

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

  async send(
    token: string,
    { title, body, imageUrl, data, tag, ttlSeconds }: Push,
  ): Promise<PushResult> {
    // Phones only load pictures over https.
    const image = imageUrl?.startsWith('https://') ? { imageUrl } : {};
    try {
      await getMessaging(this.firebase.get()).send({
        token,
        notification: { title, body, ...image },
        data,
        android: {
          priority: 'high',
          ttl: ttlSeconds * 1000,
          collapseKey: tag,
          notification: { sound: 'default', tag, channelId: CHANNEL, color: COLOR },
        },
        apns: {
          headers: {
            'apns-collapse-id': tag,
            'apns-expiration': String(Math.floor(this.clock.now().getTime() / 1000) + ttlSeconds),
          },
          // mutableContent lets the app attach the picture; category picks its action buttons.
          payload: {
            aps: {
              sound: 'default',
              threadId: tag,
              mutableContent: true,
              ...(data.type && { category: data.type }),
            },
          },
          fcmOptions: image,
        },
      });
      return 'sent';
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? String(error.code) : '';
      if (DEAD_TOKEN.includes(code)) return 'dead_token';
      // A malformed token or a malformed message: trying again changes nothing, and it may not be
      // the phone's fault.
      if (code === 'messaging/invalid-argument') return 'refused';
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
