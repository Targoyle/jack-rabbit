import { describe, expect, it } from 'vitest';

import {
  CONNECT_BACKOFF_INITIAL_MS,
  CONNECT_BACKOFF_MAX_MS,
  connectBackoffDelay,
} from '@/nostr/pool/backoff';

describe('connectBackoffDelay', () => {
  it('does not wait without failures', () => {
    expect(connectBackoffDelay(0)).toBe(0);
    expect(connectBackoffDelay(-1)).toBe(0);
  });

  it('starts at 2 seconds and doubles', () => {
    expect(connectBackoffDelay(1)).toBe(CONNECT_BACKOFF_INITIAL_MS);
    expect(connectBackoffDelay(2)).toBe(4_000);
    expect(connectBackoffDelay(3)).toBe(8_000);
    expect(connectBackoffDelay(4)).toBe(16_000);
    expect(connectBackoffDelay(5)).toBe(32_000);
  });

  it('is capped at 60 seconds', () => {
    expect(connectBackoffDelay(6)).toBe(CONNECT_BACKOFF_MAX_MS);
    expect(connectBackoffDelay(100)).toBe(CONNECT_BACKOFF_MAX_MS);
  });
});
