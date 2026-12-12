import { prisma } from '@streamline/database';

export interface PendingMessage {
  id: string;
  streamId: string;
  userId: string;
  body: string;
  createdAt: Date;
  deletedAt: Date | null;
  deletedById: string | null;
}

/**
 * Batches chat message inserts (ADR-0002: chat persistence is batched). Messages are
 * broadcast immediately and written to PostgreSQL every `intervalMs` in one createMany.
 * Moderation that targets a message still in the buffer is applied before it is written.
 */
export class MessageBuffer {
  private pending = new Map<string, PendingMessage>();
  private timer: NodeJS.Timeout | null = null;
  private flushing: Promise<void> = Promise.resolve();

  constructor(private readonly intervalMs: number) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.flush(), this.intervalMs);
    this.timer.unref();
  }

  add(message: PendingMessage): void {
    this.pending.set(message.id, message);
  }

  get(id: string): PendingMessage | undefined {
    return this.pending.get(id);
  }

  /** Pending (not yet written) messages for a stream, oldest first. */
  forStream(streamId: string): PendingMessage[] {
    return [...this.pending.values()].filter((m) => m.streamId === streamId);
  }

  markDeleted(id: string, by: string): boolean {
    const m = this.pending.get(id);
    if (!m) return false;
    m.deletedAt = new Date();
    m.deletedById = by;
    return true;
  }

  markUserDeleted(streamId: string, userId: string, by: string): void {
    for (const m of this.pending.values()) {
      if (m.streamId === streamId && m.userId === userId && !m.deletedAt) {
        m.deletedAt = new Date();
        m.deletedById = by;
      }
    }
  }

  /** Writes everything pending. Safe to call concurrently (calls are serialised). */
  flush(): Promise<void> {
    this.flushing = this.flushing.then(async () => {
      if (this.pending.size === 0) return;
      const batch = [...this.pending.values()];
      this.pending.clear();
      try {
        await prisma.chatMessage.createMany({ data: batch, skipDuplicates: true });
      } catch (err) {
        // Put the batch back so the next flush retries it.
        for (const m of batch) if (!this.pending.has(m.id)) this.pending.set(m.id, m);
        console.error(
          '[chat] failed to persist messages:',
          err instanceof Error ? err.message : err
        );
      }
    });
    return this.flushing;
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.flush();
  }
}
