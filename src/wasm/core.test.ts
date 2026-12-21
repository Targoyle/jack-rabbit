import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

import { describe, expect, it } from 'vitest';

import { detectCapabilities } from '@/wasm/capabilities';
import { availableTiers, instantiateCore, type WasmManifest } from '@/wasm/loader';
import { isTierSupported } from '@/wasm/tiers';

// wasm は node scripts/buildWasm.mjs で作る。未ビルドならこのファイルのテストは飛ばす。
const wasmDir = path.resolve(import.meta.dirname, '../../public/wasm');
const manifestPath = path.join(wasmDir, 'manifest.json');
const manifest: WasmManifest | undefined = fs.existsSync(manifestPath)
  ? (JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as WasmManifest)
  : undefined;

const sumBytesReference = (data: Uint8Array): number => data.reduce((acc, b) => (acc + b) >>> 0, 0);

// 再現できるように、固定の種から作る。
const pseudoRandomBytes = (length: number, seed: number): Uint8Array => {
  const out = new Uint8Array(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out[i] = state >>> 24;
  }
  return out;
};

describe.skipIf(manifest == null)('wasm core (built tiers)', () => {
  const tiers = manifest == null ? [] : availableTiers(manifest);

  it.each(tiers)('%s: should load and agree with the JavaScript reference', async (tier) => {
    const caps = await detectCapabilities();
    if (!isTierSupported(tier, caps)) {
      console.warn(`skip: this runtime does not support the "${tier}" tier`);
      return;
    }

    const info = manifest?.tiers[tier];
    if (info == null) throw new Error(`tier not found in manifest: ${tier}`);

    const core = await instantiateCore(
      pathToFileURL(path.join(wasmDir, info.js)).href,
      fs.readFileSync(path.join(wasmDir, info.wasm)),
    );

    expect(core.buildFeatures()).toBe(info.targetFeatures.join(','));

    // 16 バイト単位の境界の前後と、端数のある長さを通す。
    [0, 1, 15, 16, 17, 31, 32, 33, 255, 4099].forEach((length) => {
      const data = pseudoRandomBytes(length, length + 1);
      expect(core.probeSumBytes(data)).toBe(sumBytesReference(data));
    });
  });
});
