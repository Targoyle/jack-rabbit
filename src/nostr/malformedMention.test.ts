import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { malformedTlvs, runWithTimeLimit } from '@/nostr/nip19TestHelpers';
import parseTextNote from '@/nostr/parseTextNote';

describe('parseTextNote (JavaScript) with malformed TLV mentions', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(malformedTlvs)('should finish and leave it as plain text ($name)', ({ bech32 }) => {
    const text = `hello nostr:${bech32} #tag`;
    const parsed = runWithTimeLimit(() => parseTextNote(text));

    expect(parsed).toEqual([
      { type: 'PlainText', content: `hello nostr:${bech32} ` },
      { type: 'HashTag', content: '#tag', tagName: 'tag' },
    ]);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });
});
