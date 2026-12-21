import {
  verifyEvent as verifyEventPure,
  type Event as NostrEvent,
  type VerifiedEvent,
} from 'nostr-tools/pure';

import { EventVerifier } from '@/nostr/pool/eventVerifier';
import { VerifiedEventCache } from '@/nostr/pool/verifiedEventCache';
import { VerifyGate } from '@/nostr/pool/verifyGate';
import {
  VerifyWorkerClient,
  type VerifyWorkerClientOptions,
} from '@/nostr/pool/verifyWorkerClient';

/**
 * Event signature verification for the pool, mostly in workers.
 *
 * Relay messages pass through a per-socket VerifyGate, which holds EVENT
 * messages until a worker has checked the id hash and the signature, and
 * drops the ones that fail. Verified events are remembered in a cache, so
 * the synchronous `verifyEvent` nostr-tools calls when it parses a
 * delivered message only recomputes the id hash and looks the event up.
 *
 * Anything the workers cannot check is verified synchronously instead:
 * with nostr-wasm on the main thread when it is ready (the previous
 * behavior), and with the pure JavaScript implementation before that or if
 * nostr-wasm failed to load. No path accepts an event without a full check.
 */

export type EventVerificationOptions = {
  /** Main-thread nostr-wasm verifier, once initialized. Throws on failure. */
  mainThreadVerifier?: () => ((event: NostrEvent) => void) | undefined;
  workerClient?: VerifyWorkerClient;
  workerOptions?: VerifyWorkerClientOptions;
  cacheCapacity?: number;
};

export class EventVerification {
  private readonly cache: VerifiedEventCache;

  private readonly client: VerifyWorkerClient;

  private readonly synchronous: EventVerifier;

  constructor(options: EventVerificationOptions = {}) {
    this.cache = new VerifiedEventCache(options.cacheCapacity);
    this.client = options.workerClient ?? new VerifyWorkerClient(options.workerOptions);
    const mainThreadVerifier = options.mainThreadVerifier ?? (() => undefined);
    // The same decision logic as in the workers, so no path is weaker.
    this.synchronous = new EventVerifier((event) => {
      const wasmVerify = mainThreadVerifier();
      if (wasmVerify != null) {
        wasmVerify(event);
      } else if (!verifyEventPure(event)) {
        throw new Error('signature is invalid');
      }
    });
  }

  /** Creates the gate for one socket. `deliver` receives messages in order. */
  createGate(deliver: (event: MessageEvent) => void): VerifyGate {
    return new VerifyGate(deliver, {
      client: this.client,
      verifySynchronously: (raw) => this.verifyRawSynchronously(raw),
      rememberVerified: (key) => this.cache.add(key),
    });
  }

  /**
   * The synchronous check nostr-tools runs on every delivered EVENT.
   * Cache hits still recompute the id hash, so content swapped under a
   * known id is rejected; misses get the full synchronous verification.
   */
  readonly verifyEvent = (event: NostrEvent): event is VerifiedEvent => {
    if (this.cache.hasVerified(event)) return true;
    return this.verifySynchronously(event);
  };

  dispose(): void {
    this.client.dispose();
  }

  private verifyRawSynchronously(raw: string): boolean {
    const verdict = this.synchronous.verifyRawMessage(raw);
    if (verdict.valid && verdict.key != null) this.cache.add(verdict.key);
    return verdict.valid;
  }

  private verifySynchronously(event: NostrEvent): boolean {
    const verdict = this.synchronous.verifyEvent(event);
    if (verdict.valid && verdict.key != null) this.cache.add(verdict.key);
    return verdict.valid;
  }
}
