import { describe, expect, it } from 'vitest';

import { isTierSupported, selectTier, WasmTiers, type WasmFeatureSupport } from '@/wasm/tiers';

const support = (overrides: Partial<WasmFeatureSupport> = {}): WasmFeatureSupport => ({
  wasm: true,
  simd: true,
  relaxedSimd: true,
  ...overrides,
});

describe('isTierSupported', () => {
  it('should reject every tier when WebAssembly is unavailable', () => {
    const none = support({ wasm: false });
    WasmTiers.forEach((tier) => {
      expect(isTierSupported(tier, none)).toBe(false);
    });
  });

  it('should require simd128 for the relaxed-simd tier', () => {
    expect(isTierSupported('relaxed-simd', support({ simd: false }))).toBe(false);
  });
});

describe('selectTier', () => {
  it('should prefer relaxed-simd when everything is supported and built', () => {
    expect(selectTier(support(), WasmTiers)).toBe('relaxed-simd');
  });

  it('should fall back to simd without Relaxed SIMD', () => {
    expect(selectTier(support({ relaxedSimd: false }), WasmTiers)).toBe('simd');
  });

  it('should fall back to baseline without SIMD', () => {
    expect(selectTier(support({ simd: false, relaxedSimd: false }), WasmTiers)).toBe('baseline');
  });

  it('should skip tiers that are not built', () => {
    expect(selectTier(support(), ['simd', 'baseline'])).toBe('simd');
    expect(selectTier(support(), ['baseline'])).toBe('baseline');
  });

  it('should return undefined when no built tier is supported', () => {
    expect(selectTier(support({ simd: false, relaxedSimd: false }), ['simd'])).toBeUndefined();
    expect(selectTier(support(), [])).toBeUndefined();
    expect(selectTier(support({ wasm: false }), WasmTiers)).toBeUndefined();
  });
});
