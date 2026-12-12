import type { Redis } from 'ioredis';
import { CHAT_EVENTS_CHANNEL, type ChatBusEvent } from '@streamline/types';

export { CHAT_EVENTS_CHANNEL };
export type ChatEvent = ChatBusEvent;

/**
 * Cross-instance event bus over Redis pub/sub. Every instance (including the publisher)
 * handles each event once and emits only to its own sockets, so clients get exactly one
 * copy. Without Redis, events are handled locally.
 */
export class ChatBus {
  private handler: (e: ChatEvent) => void = () => undefined;

  constructor(
    private readonly pub: Redis | null,
    private readonly sub: Redis | null
  ) {}

  async start(handler: (e: ChatEvent) => void): Promise<void> {
    this.handler = handler;
    if (!this.sub) return;
    this.sub.on('message', (channel, raw) => {
      if (channel !== CHAT_EVENTS_CHANNEL) return;
      try {
        this.handler(JSON.parse(raw) as ChatEvent);
      } catch {
        // ignore malformed events
      }
    });
    await this.sub.subscribe(CHAT_EVENTS_CHANNEL).catch(() => undefined);
  }

  async publish(event: ChatEvent): Promise<void> {
    if (this.pub?.status === 'ready' && this.sub?.status === 'ready') {
      await this.pub.publish(CHAT_EVENTS_CHANNEL, JSON.stringify(event));
    } else {
      this.handler(event);
    }
  }
}
