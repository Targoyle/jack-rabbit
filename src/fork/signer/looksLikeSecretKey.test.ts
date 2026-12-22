import { describe, expect, it } from 'vitest';

import looksLikeSecretKey from '@/fork/signer/looksLikeSecretKey';
import { alice } from '@/nostr/signer/signerTestKeys';

describe('looksLikeSecretKey', () => {
  it('accepts a complete nsec or 64 hex digits', () => {
    [alice.nsec, alice.nsec.toUpperCase(), alice.hex, 'Ab'.repeat(32)].forEach((text) => {
      expect(looksLikeSecretKey(text)).toBe(true);
    });
  });

  it('rejects anything else, so that typing does not submit early', () => {
    [
      '',
      alice.nsec.slice(0, -1),
      `${alice.nsec}q`,
      alice.hex.slice(1),
      `${alice.hex}1`,
      `n${alice.hex.slice(1)}`,
      alice.pubkey.replace(/^./, 'g'),
      alice.nsec.replace('nsec', 'npub'),
    ].forEach((text) => expect(looksLikeSecretKey(text)).toBe(false));
  });
});
