import { getEventHash, type Event as NostrEvent } from 'nostr-tools/pure';

/**
 * Events that have already passed full verification (id hash and signature),
 * remembered so that the synchronous `verifyEvent` nostr-tools calls on the
 * main thread can answer without redoing the signature check.
 *
 * An entry is keyed by `id:sig:pubkey` only. That is enough because looking
 * an event up first recomputes its id hash from its content (see
 * `hasVerified`): an event whose content was swapped under the same id does
 * not hash to that id, so it never reaches the lookup. The signature check
 * that produced the entry covered exactly this id, signature, and pubkey.
 */
export const verifiedEventKey = (event: { id: string; sig: string; pubkey: string }): string =>
  `${event.id}:${event.sig}:${event.pubkey}`;

const VERIFIED_KEY_PATTERN = /^[a-f0-9]{64}:[a-f0-9]{128}:[a-f0-9]{64}$/;

export const isVerifiedEventKey = (key: unknown): key is string =>
  typeof key === 'string' && VERIFIED_KEY_PATTERN.test(key);

export class VerifiedEventCache {
  private readonly keys = new Map<string, true>();

  constructor(private readonly capacity: number = 8192) {}

  get size(): number {
    return this.keys.size;
  }

  /** Records a key that full verification has accepted. Malformed keys are ignored. */
  add(key: string): void {
    if (!isVerifiedEventKey(key)) return;
    this.keys.delete(key);
    this.keys.set(key, true);
    while (this.keys.size > this.capacity) {
      const oldest = this.keys.keys().next().value;
      if (oldest == null) break;
      this.keys.delete(oldest);
    }
  }

  /**
   * True only when the event's content hashes to its id and that exact
   * id/signature/pubkey combination was verified before. A malformed event
   * (wrong field types, id mismatch) is simply not in the cache.
   */
  hasVerified(event: NostrEvent): boolean {
    let hash: string;
    try {
      hash = getEventHash(event);
    } catch {
      return false;
    }
    if (hash !== event.id) return false;
    const key = verifiedEventKey(event);
    if (!this.keys.has(key)) return false;
    // Refresh the eviction order: duplicates from other relays are likely.
    this.keys.delete(key);
    this.keys.set(key, true);
    return true;
  }
}
