import { describe, expect, it } from 'vitest';

import { detectCapabilities } from '@/wasm/capabilities';

describe('detectCapabilities', () => {
  it('should detect WebAssembly and fixed-width SIMD on the test runtime', async () => {
    // Node.js 20 以降（V8）は simd128 に対応している。
    // ここが false になるなら、検出用モジュールのバイト列が壊れている。
    const caps = await detectCapabilities();
    expect(caps.wasm).toBe(true);
    expect(caps.simd).toBe(true);
  });

  it('should not report shared-memory threads without cross-origin isolation', async () => {
    const caps = await detectCapabilities();
    expect(caps.crossOriginIsolated).toBe(false);
    expect(caps.sharedMemoryThreads).toBe(false);
  });

  it('should report a positive hardware concurrency', async () => {
    const caps = await detectCapabilities();
    expect(caps.hardwareConcurrency).toBeGreaterThanOrEqual(1);
  });
});
