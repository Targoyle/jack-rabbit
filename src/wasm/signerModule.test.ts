import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { hasBuiltSigner, instantiateBuiltSigner } from '@/wasm/builtSigner';
import { type WasmManifest } from '@/wasm/loader';
import { hasSignerExports, loadSigner, type SignerExports } from '@/wasm/signerModule';

const signerExports: SignerExports = {
  signerLogin: () => undefined,
  signerPublicKey: () => undefined,
  signerLogout: () => {},
  signerSign: () => undefined,
  signerNip04Encrypt: () => undefined,
  signerNip04Decrypt: () => undefined,
};

describe('hasSignerExports', () => {
  it('should reject a module without all of the signer functions', () => {
    expect(hasSignerExports({})).toBe(false);
    expect(hasSignerExports({ ...signerExports, signerSign: undefined })).toBe(false);
    expect(hasSignerExports(signerExports)).toBe(true);
  });

  it.skipIf(!hasBuiltSigner)('should accept the built module', async () => {
    const { signer } = await instantiateBuiltSigner();
    expect(hasSignerExports(signer)).toBe(true);
  });
});

describe('loadSigner', () => {
  const baseUrl = new URL('https://example.com/wasm/');
  const file = { js: 'a.js', wasm: 'a.wasm', bytes: 1, sha256: '0123456789abcdef0123' };
  const manifest: WasmManifest = {
    crate: 'jack-rabbit-core',
    rustc: '',
    wasmBindgen: '',
    tiers: { baseline: { ...file, targetFeatures: [] } },
  };

  const fetchMock = vi.fn<(url: URL) => Promise<Response>>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('should give up without a manifest, or with one that has no signer', async () => {
    const responses = [
      () => Promise.reject(new Error('offline')),
      () => Promise.resolve(new Response('', { status: 404 })),
      () => Promise.resolve(new Response('<!doctype html>')),
      () => Promise.resolve(Response.json(manifest)),
    ];
    for (const response of responses) {
      fetchMock.mockImplementation(response);
      expect(await loadSigner(baseUrl)).toBeUndefined();
    }
    expect(fetchMock.mock.calls.map(([url]) => url.href)).toEqual(
      responses.map(() => 'https://example.com/wasm/manifest.json'),
    );
  });

  it('should give up when the module fails to load, or lacks the signer functions', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const js = 'export default async () => {}; export const signerLogin = () => {};';
    for (const signerJs of ['data:text/javascript,throw 1', `data:text/javascript,${js}`]) {
      fetchMock.mockResolvedValue(
        Response.json({ ...manifest, signer: { ...file, js: signerJs } }),
      );
      expect(await loadSigner(baseUrl)).toBeUndefined();
    }
    expect(error).toHaveBeenCalledTimes(2);
  });

  it('should not request anything in an environment without wasm', async () => {
    vi.stubGlobal('WebAssembly', undefined);
    expect(await loadSigner(baseUrl)).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
