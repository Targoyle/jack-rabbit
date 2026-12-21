import { describe, expect, it, vi } from 'vitest';

import { runWithTimeLimit } from '@/nostr/nip19TestHelpers';
import parseTextNote from '@/nostr/parseTextNote';
import { parseTextNotesWithCore, tryParseTextNoteWasm } from '@/wasm/textNoteScanner';

const mocks = vi.hoisted(() => {
  const state = { disabled: false };
  const scanTextNotes = vi.fn((): Uint32Array => {
    throw new Error('RuntimeError: unreachable');
  });
  const core = { buildFeatures: () => '', scanTextNotes };
  return {
    state,
    scanTextNotes,
    peekCore: () => (state.disabled ? undefined : { tier: 'baseline' as const, core }),
    disableCore: vi.fn(() => {
      state.disabled = true;
    }),
  };
});

vi.mock('@/wasm/core', () => ({
  peekCore: mocks.peekCore,
  disableCore: mocks.disableCore,
}));

describe('tryParseTextNoteWasm', () => {
  it('should fall back to JavaScript once the wasm call throws, and stop calling wasm', () => {
    const text = 'hello https://example.com/a?b=~c #tag';

    expect(tryParseTextNoteWasm(text)).toBeUndefined();
    expect(mocks.disableCore).toHaveBeenCalledTimes(1);

    const parsed = parseTextNote(text);
    expect(parsed.map((node) => node.type)).toEqual(['PlainText', 'URL', 'PlainText', 'HashTag']);
    expect(parsed[1].content).toBe('https://example.com/a?b=~c');
    expect(mocks.scanTextNotes).toHaveBeenCalledTimes(1);
  });
});

describe('parseTextNotesWithCore', () => {
  it('should throw instead of looping when wasm returns a TLV with a leftover byte', () => {
    // [件数, ノード数, 種別 (bech32), 開始, 終了, 追加の語数, nprofile, isNIP19, バイト数, データ]
    const words = Uint32Array.from([1, 1, 3, 0, 4, 4, 2, 0, 1, 0]);
    const core = { buildFeatures: () => '', scanTextNotes: () => words };

    expect(() => runWithTimeLimit(() => parseTextNotesWithCore(core, ['text']))).toThrow(
      'not enough data to read TLV',
    );
  });
});
