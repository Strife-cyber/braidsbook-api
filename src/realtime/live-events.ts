import { Injectable, Logger } from '@nestjs/common';
import type { Call, CallEndReason } from '../messaging/call.contracts.js';
import type { Message } from '../messaging/chat.contracts.js';
import type { Notification } from '../notifications/notification.contracts.js';

// What the server sends. A live event is only a faster copy of what the API answers: it may be
// lost, so the app asks the API again after every reconnection.
export type LiveEventMap = {
  'chat:message': Message;
  'chat:message-deleted': { conversationId: string; messageId: string };
  'chat:read': { conversationId: string; userId: string; lastReadAt: string };
  'notification:new': Notification;
  // Ask the API again: offers came in, were withdrawn or the search ended.
  'search:changed': { reservationId: string };
  'chat:typing': { conversationId: string; userId: string };
  'call:ringing': Call;
  'call:answered': { callId: string; conversationId: string; userId: string };
  'call:ended': { callId: string; conversationId: string; reason: CallEndReason };
};

type Sender = (userIds: string[], event: string, payload: object) => void;
type Listener = (userId: string, data: unknown) => Promise<void>;

// What features use; the connections themselves are the business of RealtimeServer.
@Injectable()
export class LiveEvents {
  readonly listeners = new Map<string, Listener>();
  private readonly logger = new Logger(LiveEvents.name);
  private sender: Sender | undefined;

  // To every device of these people. Call it after the transaction, never inside.
  send<E extends keyof LiveEventMap>(userIds: string[], event: E, payload: LiveEventMap[E]): void {
    if (userIds.length === 0) return;
    try {
      this.sender?.(userIds, event, payload);
    } catch (error) {
      this.logger.error(`Could not send ${event}`, error);
    }
  }

  // Something the app sends. Called while the modules are built.
  on(event: string, listener: Listener): void {
    this.listeners.set(event, listener);
  }

  connect(sender: Sender): void {
    this.sender = sender;
  }
}
