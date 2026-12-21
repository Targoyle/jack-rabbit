import { describe, expect, it, vi } from 'vitest';

import parseTextNote from '@/nostr/parseTextNote';
import { tryParseTextNoteWasm } from '@/wasm/textNoteScanner';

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
