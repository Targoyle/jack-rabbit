import { describe, expect, it } from 'vitest';

import { builtTiers, instantiateBuiltTier } from '@/wasm/builtTiers';
import { hasSignerExports, type CoreModule } from '@/wasm/loader';

describe('hasSignerExports', () => {
  const textOnlyCore: CoreModule = {
    buildFeatures: () => '',
    scanTextNotes: () => new Uint32Array(),
  };

  it('should reject a module without all of the signer functions', () => {
    expect(hasSignerExports(textOnlyCore)).toBe(false);
    expect(hasSignerExports({ ...textOnlyCore, signerLogin: () => undefined })).toBe(false);
  });

  it.each(builtTiers)('should accept the built module (%s)', async (tier) => {
    const { core } = await instantiateBuiltTier(tier);
    expect(hasSignerExports(core)).toBe(true);
  });
});
