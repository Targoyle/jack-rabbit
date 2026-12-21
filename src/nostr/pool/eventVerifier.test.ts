import {
  finalizeEvent,
  generateSecretKey,
  verifyEvent as verifyEventPure,
  type Event as NostrEvent,
} from 'nostr-tools/pure';
import { initNostrWasm, type Nostr } from 'nostr-wasm';
import { beforeAll, describe, expect, it } from 'vitest';

import { EventVerifier } from '@/nostr/pool/eventVerifier';

const secretKey = generateSecretKey();

const signed = (content: string, overrides: Partial<NostrEvent> = {}): NostrEvent => {
  const event = finalizeEvent(
    { kind: 1, created_at: 1_700_000_000, tags: [['t', 'test']], content },
    secretKey,
  );
  // Round-trip through JSON, as a relay message would, to drop the
  // verified marker finalizeEvent stamps on the object.
  return { ...(JSON.parse(JSON.stringify(event)) as NostrEvent), ...overrides };
};

const rawOf = (event: unknown): string => JSON.stringify(['EVENT', 'sub:1', event]);

describe('event verification', () => {
  let nw: Nostr;
  let verifier: EventVerifier;

  beforeAll(async () => {
    nw = await initNostrWasm();
    verifier = new EventVerifier((event) => nw.verifyEvent(event));
  });

  it('accepts a valid event and returns its cache key', () => {
    const event = signed('hello');
    const verdict = verifier.verifyRawMessage(rawOf(event));
    expect(verdict.valid).toBe(true);
    expect(verdict.key).toBe(`${event.id}:${event.sig}:${event.pubkey}`);
  });

  it('rejects an invalid signature', () => {
    const event = signed('hello', { sig: '0'.repeat(128) });
    expect(verifier.verifyRawMessage(rawOf(event)).valid).toBe(false);
  });

  it('rejects a tampered id', () => {
    const event = signed('hello', { id: '0'.repeat(64) });
    expect(verifier.verifyRawMessage(rawOf(event)).valid).toBe(false);
  });

  it('rejects content swapped under a known id, even after the original passed', () => {
    const original = signed('original');
    expect(verifier.verifyRawMessage(rawOf(original)).valid).toBe(true);
    const swapped = { ...original, content: 'swapped' };
    expect(verifier.verifyRawMessage(rawOf(swapped)).valid).toBe(false);
    // The same id, sig, and pubkey with the original content still passes.
    expect(verifier.verifyRawMessage(rawOf(original)).valid).toBe(true);
  });

  it('rejects a signature from another key', () => {
    const other = finalizeEvent(
      { kind: 1, created_at: 1_700_000_000, tags: [], content: 'hello' },
      generateSecretKey(),
    );
    const event = signed('hello', { sig: other.sig });
    expect(verifier.verifyRawMessage(rawOf(event)).valid).toBe(false);
  });

  it('rejects malformed messages and events', () => {
    const event = signed('hello');
    const malformed: string[] = [
      'not json',
      '[]',
      JSON.stringify(['EOSE', 'sub:1']),
      JSON.stringify(['EVENT', 'sub:1']),
      JSON.stringify(['EVENT', 'sub:1', null]),
      JSON.stringify(['EVENT', 'sub:1', 'hello']),
      rawOf({ ...event, id: event.id.toUpperCase() }),
      rawOf({ ...event, sig: event.sig.slice(2) }),
      rawOf({ ...event, pubkey: 'zz'.repeat(32) }),
      rawOf({ ...event, kind: '1' }),
      rawOf({ ...event, created_at: '1700000000' }),
      rawOf({ ...event, tags: 'test' }),
      rawOf({ ...event, content: 42 }),
    ];
    malformed.forEach((raw) => {
      expect(verifier.verifyRawMessage(raw).valid).toBe(false);
    });
  });

  it('agrees with the pure JavaScript implementation', () => {
    const valid = signed('一致の確認');
    const cases: NostrEvent[] = [
      valid,
      signed(''),
      signed('x'.repeat(10_000)),
      { ...valid, sig: 'f'.repeat(128) },
      { ...valid, id: 'f'.repeat(64) },
      { ...valid, content: 'tampered' },
      { ...valid, created_at: valid.created_at + 1 },
      { ...valid, tags: [['t', 'other']] },
      { ...valid, kind: 7 },
    ];
    cases.forEach((event) => {
      const wire = JSON.parse(JSON.stringify(event)) as NostrEvent;
      let pureValid = false;
      try {
        pureValid = verifyEventPure(JSON.parse(JSON.stringify(event)) as NostrEvent);
      } catch {
        pureValid = false;
      }
      expect(verifier.verifyEvent(wire).valid).toBe(pureValid);
    });
  });

  it('remembers verdicts but stays within its capacity', () => {
    let signatureChecks = 0;
    const counting = new EventVerifier((event) => {
      signatureChecks += 1;
      nw.verifyEvent(event);
    }, 4);
    const events = Array.from({ length: 6 }, (_, i) => signed(`event ${i}`));
    events.forEach((event) => {
      expect(counting.verifyEvent(event).valid).toBe(true);
    });
    expect(signatureChecks).toBe(6);
    // The most recent verdict is cached; the oldest was evicted.
    expect(counting.verifyEvent(events[5]).valid).toBe(true);
    expect(signatureChecks).toBe(6);
    expect(counting.verifyEvent(events[0]).valid).toBe(true);
    expect(signatureChecks).toBe(7);
  });
});
