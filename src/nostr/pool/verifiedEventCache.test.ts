import { finalizeEvent, generateSecretKey, type Event as NostrEvent } from 'nostr-tools/pure';
import { describe, expect, it } from 'vitest';

import { VerifiedEventCache, verifiedEventKey } from '@/nostr/pool/verifiedEventCache';

const secretKey = generateSecretKey();

const signed = (content: string): NostrEvent => {
  const event = finalizeEvent({ kind: 1, created_at: 1_700_000_000, tags: [], content }, secretKey);
  return JSON.parse(JSON.stringify(event)) as NostrEvent;
};

describe('verified event cache', () => {
  it('recognizes an event that was verified before', () => {
    const cache = new VerifiedEventCache();
    const event = signed('hello');
    expect(cache.hasVerified(event)).toBe(false);
    cache.add(verifiedEventKey(event));
    expect(cache.hasVerified(event)).toBe(true);
    expect(cache.hasVerified({ ...event })).toBe(true);
  });

  it('rejects content swapped under a known id', () => {
    const cache = new VerifiedEventCache();
    const event = signed('original');
    cache.add(verifiedEventKey(event));
    expect(cache.hasVerified({ ...event, content: 'swapped' })).toBe(false);
    expect(cache.hasVerified({ ...event, tags: [['t', 'x']] })).toBe(false);
    expect(cache.hasVerified({ ...event, created_at: event.created_at + 1 })).toBe(false);
    expect(cache.hasVerified({ ...event, kind: 7 })).toBe(false);
  });

  it('rejects a different signature or pubkey for a known id', () => {
    const cache = new VerifiedEventCache();
    const event = signed('hello');
    cache.add(verifiedEventKey(event));
    expect(cache.hasVerified({ ...event, sig: '0'.repeat(128) })).toBe(false);
    const other = finalizeEvent(
      { kind: 1, created_at: 1_700_000_000, tags: [], content: 'other' },
      generateSecretKey(),
    );
    expect(cache.hasVerified({ ...event, pubkey: other.pubkey })).toBe(false);
  });

  it('ignores malformed keys and malformed events', () => {
    const cache = new VerifiedEventCache();
    cache.add('not-a-key');
    cache.add(`${'a'.repeat(64)}:${'b'.repeat(128)}`);
    expect(cache.size).toBe(0);
    const event = signed('hello');
    expect(cache.hasVerified({ ...event, kind: '1' } as unknown as NostrEvent)).toBe(false);
    expect(cache.hasVerified({} as NostrEvent)).toBe(false);
  });

  it('evicts the least recently used entries beyond its capacity', () => {
    const cache = new VerifiedEventCache(3);
    const events = Array.from({ length: 4 }, (_, i) => signed(`event ${i}`));
    events.slice(0, 3).forEach((event) => cache.add(verifiedEventKey(event)));
    // Touch the oldest so the second becomes the eviction candidate.
    expect(cache.hasVerified(events[0])).toBe(true);
    cache.add(verifiedEventKey(events[3]));
    expect(cache.size).toBe(3);
    expect(cache.hasVerified(events[0])).toBe(true);
    expect(cache.hasVerified(events[1])).toBe(false);
    expect(cache.hasVerified(events[3])).toBe(true);
  });
});
