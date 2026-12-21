import type { VerifyOutcome, VerifyWorkerClient } from '@/nostr/pool/verifyWorkerClient';

/**
 * Per-socket gate between a relay WebSocket and nostr-tools.
 *
 * EVENT messages are held until a worker has verified the id hash and the
 * signature; invalid ones are dropped here and never reach nostr-tools.
 * Every other message passes, but only in arrival order: an EOSE that
 * arrived after an EVENT is delivered after that EVENT, exactly as it would
 * have been without the gate.
 *
 * The gate never lets an unverified EVENT through:
 * - a message that does not look like `["EVENT",...]` at a glance is
 *   delivered as-is, and nostr-tools' synchronous `verifyEvent` (which the
 *   pool still provides) checks it on the main thread, as before;
 * - when no worker is available, EVENT messages are likewise delivered
 *   as-is for synchronous verification;
 * - when a worker outcome says `fallback`, or the queue overflows, the
 *   message is verified synchronously here before it is delivered or
 *   dropped.
 */

export type VerifyGateOptions = {
  client: VerifyWorkerClient;
  /** Synchronous full verification of a raw EVENT message. */
  verifySynchronously: (raw: string) => boolean;
  /** Records a worker-verified event so the main thread can skip rechecking. */
  rememberVerified: (key: string) => void;
  maxQueuedMessages?: number;
  maxQueuedBytes?: number;
};

type QueuedMessage = {
  event: MessageEvent;
  /** The raw EVENT message, present while verification may still be needed. */
  raw?: string;
  /** undefined while verification is still pending. */
  deliver: boolean | undefined;
  bytes: number;
};

const looksLikeEventMessage = (data: unknown): data is string =>
  typeof data === 'string' && data.startsWith('["EVENT"');

export class VerifyGate {
  private readonly client: VerifyWorkerClient;

  private readonly verifySynchronously: (raw: string) => boolean;

  private readonly rememberVerified: (key: string) => void;

  private readonly maxQueuedMessages: number;

  private readonly maxQueuedBytes: number;

  private queue: QueuedMessage[] = [];

  private queuedBytes = 0;

  private closed = false;

  constructor(
    private readonly deliverMessage: (event: MessageEvent) => void,
    options: VerifyGateOptions,
  ) {
    this.client = options.client;
    this.verifySynchronously = options.verifySynchronously;
    this.rememberVerified = options.rememberVerified;
    this.maxQueuedMessages = options.maxQueuedMessages ?? 1024;
    this.maxQueuedBytes = options.maxQueuedBytes ?? 8 * 1024 * 1024;
  }

  handleMessage(event: MessageEvent): void {
    if (this.closed) return;
    if (!looksLikeEventMessage(event.data) || this.client.state === 'unavailable') {
      // Not an EVENT message, or no worker to check it with. Either way it
      // keeps its place in the order, and nostr-tools verifies EVENT
      // messages synchronously when it parses them.
      this.enqueue({ event, deliver: true, bytes: this.sizeOf(event) });
      return;
    }
    const raw = event.data;
    const queued: QueuedMessage = { event, raw, deliver: undefined, bytes: raw.length };
    this.enqueue(queued);
    if (queued.deliver === undefined) {
      this.client.submit(raw, (outcome) => this.resolve(queued, outcome));
    }
  }

  /**
   * The socket is gone. Messages that are ready and at the head of the
   * queue are still delivered; anything still waiting for verification is
   * discarded. A reconnect replays stored events, and because discarded
   * events never reached nostr-tools' duplicate tracking, the replay is
   * accepted.
   */
  close(): void {
    if (this.closed) return;
    this.pump();
    this.closed = true;
    this.queue = [];
    this.queuedBytes = 0;
  }

  private sizeOf(event: MessageEvent): number {
    return typeof event.data === 'string' ? event.data.length : 0;
  }

  private enqueue(queued: QueuedMessage): void {
    this.queue.push(queued);
    this.queuedBytes += queued.bytes;
    this.pump();
    this.enforceCap();
  }

  /**
   * A relay sending faster than the workers verify must not grow this queue
   * without bound. The oldest pending messages are verified synchronously
   * until the queue fits again; that costs main-thread time, but no more
   * than the previous design spent on every event.
   */
  private enforceCap(): void {
    while (
      !this.closed &&
      (this.queue.length > this.maxQueuedMessages || this.queuedBytes > this.maxQueuedBytes)
    ) {
      const oldest = this.queue.find((queued) => queued.deliver === undefined);
      if (oldest == null) return;
      this.resolveSynchronously(oldest);
    }
  }

  private resolve(queued: QueuedMessage, outcome: VerifyOutcome): void {
    if (queued.deliver !== undefined) return;
    if (outcome.status === 'fallback') {
      this.resolveSynchronously(queued);
      return;
    }
    if (outcome.valid && outcome.key != null) this.rememberVerified(outcome.key);
    queued.deliver = outcome.valid;
    this.pump();
  }

  private resolveSynchronously(queued: QueuedMessage): void {
    if (queued.deliver !== undefined) return;
    let valid = false;
    try {
      valid = queued.raw != null && this.verifySynchronously(queued.raw);
    } catch {
      valid = false;
    }
    queued.deliver = valid;
    this.pump();
  }

  private pump(): void {
    while (!this.closed && this.queue.length > 0 && this.queue[0].deliver !== undefined) {
      const head = this.queue.shift() as QueuedMessage;
      this.queuedBytes -= head.bytes;
      if (head.deliver) this.deliverMessage(head.event);
    }
  }
}
