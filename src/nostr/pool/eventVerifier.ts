import { getEventHash, validateEvent, type Event as NostrEvent } from 'nostr-tools/pure';

import { verifiedEventKey } from '@/nostr/pool/verifiedEventCache';

/**
 * Verification of one raw relay message, shared by the verify worker and the
 * tests. This is the only place that decides whether an EVENT message from a
 * relay is genuine, so it must never accept anything the previous
 * main-thread check would have rejected:
 *
 * - the message must be a JSON array whose first element is "EVENT",
 * - the event must have the field types `validateEvent` requires,
 * - id, pubkey, and sig must be lowercase hex of the exact length (the
 *   nostr-wasm check alone parses hex loosely, so this runs first),
 * - the id must be the hash of the event content,
 * - the signature must verify for that id and pubkey.
 */

export type EventVerdict = {
  valid: boolean;
  /** Cache key for the main thread, present only when `valid` is true. */
  key?: string;
};

/** Throws when the signature does not verify, like nostr-wasm's verifyEvent. */
export type SignatureVerifier = (event: NostrEvent) => void;

const ID_PATTERN = /^[a-f0-9]{64}$/;
const SIG_PATTERN = /^[a-f0-9]{128}$/;

const INVALID: EventVerdict = { valid: false };

export class EventVerifier {
  /**
   * Verdicts by `id:sig:pubkey`, for the duplicates every relay sends.
   * A cached verdict is only reused after the id hash has been recomputed
   * from the content, so the same id with different content cannot reuse it.
   */
  private readonly verdicts = new Map<string, boolean>();

  constructor(
    private readonly verifySignature: SignatureVerifier,
    private readonly capacity: number = 8192,
  ) {}

  verifyRawMessage(raw: string): EventVerdict {
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      return INVALID;
    }
    if (!Array.isArray(data) || data[0] !== 'EVENT') return INVALID;
    return this.verifyEvent(data[2]);
  }

  verifyEvent(event: unknown): EventVerdict {
    if (!validateEvent(event)) return INVALID;
    const candidate = event as NostrEvent;
    if (
      typeof candidate.id !== 'string' ||
      !ID_PATTERN.test(candidate.id) ||
      !ID_PATTERN.test(candidate.pubkey) ||
      typeof candidate.sig !== 'string' ||
      !SIG_PATTERN.test(candidate.sig)
    ) {
      return INVALID;
    }
    let hash: string;
    try {
      hash = getEventHash(candidate);
    } catch {
      return INVALID;
    }
    if (hash !== candidate.id) return INVALID;

    const key = verifiedEventKey(candidate);
    const cached = this.verdicts.get(key);
    if (cached != null) {
      this.verdicts.delete(key);
      this.verdicts.set(key, cached);
      return cached ? { valid: true, key } : INVALID;
    }

    let valid = true;
    try {
      this.verifySignature(candidate);
    } catch {
      valid = false;
    }
    this.verdicts.set(key, valid);
    while (this.verdicts.size > this.capacity) {
      const oldest = this.verdicts.keys().next().value;
      if (oldest == null) break;
      this.verdicts.delete(oldest);
    }
    return valid ? { valid: true, key } : INVALID;
  }
}
