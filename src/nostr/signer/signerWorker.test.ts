import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type SignerRequest, type SignerResponse } from '@/nostr/signer/protocol';
import { alice, asciiBytes } from '@/nostr/signer/signerTestKeys';
import { type CoreModule, type LoadedCore } from '@/wasm/loader';

const origin = 'https://example.com';

const loadCore = vi.fn<(options: { baseUrl: URL }) => Promise<LoadedCore | undefined>>();

vi.mock('@/wasm/loader', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadCore,
}));

/** Runs the worker entry point against a stand-in for the worker's global scope. */
const startWorker = async () => {
  const responses: SignerResponse[] = [];
  const scope = {
    location: { origin },
    postMessage: (response: SignerResponse) => responses.push(response),
    onmessage: null as ((ev: { data: SignerRequest }) => void) | null,
  };
  vi.stubGlobal('self', scope);
  vi.resetModules();
  await import('@/nostr/signer/signerWorker');
  const login = (wasmBaseUrl: string) =>
    scope.onmessage?.({
      data: { id: 1, type: 'login', secret: asciiBytes(alice.nsec).buffer, wasmBaseUrl },
    });
  return { responses, login };
};

const textOnlyCore: CoreModule = {
  buildFeatures: () => '',
  scanTextNotes: () => new Uint32Array(),
};

const signerCore: CoreModule = {
  ...textOnlyCore,
  signerLogin: () => alice.pubkey,
  signerPublicKey: () => alice.pubkey,
  signerLogout: () => {},
  signerSign: () => undefined,
  signerNip04Encrypt: () => undefined,
  signerNip04Decrypt: () => undefined,
};

const loggedInWith = (backend: string) => [
  { id: 1, ok: true, result: { pubkey: alice.pubkey, backend } },
];

describe('signer worker', () => {
  beforeEach(() => {
    loadCore.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps the key in wasm when the module has the signer', async () => {
    loadCore.mockResolvedValue({ tier: 'simd', core: signerCore });
    const { responses, login } = await startWorker();
    login(`${origin}/wasm/`);
    await vi.waitFor(() => expect(responses).toEqual(loggedInWith('wasm')));
    expect(loadCore.mock.calls[0][0].baseUrl.href).toBe(`${origin}/wasm/`);
  });

  it('falls back to JavaScript without wasm, or with a module that has no signer', async () => {
    for (const loaded of [undefined, { tier: 'simd', core: textOnlyCore } as const]) {
      loadCore.mockResolvedValue(loaded);
      const { responses, login } = await startWorker();
      login(`${origin}/wasm/`);
      await vi.waitFor(() => expect(responses).toEqual(loggedInWith('javascript')));
    }
  });

  it('does not wait for the wasm module forever', async () => {
    loadCore.mockReturnValue(new Promise(() => {}));
    const { responses, login } = await startWorker();
    vi.useFakeTimers();
    login(`${origin}/wasm/`);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(responses).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(responses).toEqual(loggedInWith('javascript'));
  });

  it('loads code only from its own origin', async () => {
    for (const url of [
      'https://evil.example/wasm/',
      'http://example.com/wasm/',
      'https://example.com.evil.example/',
      `blob:${origin}/0b5ae5f0-0000-4000-8000-000000000000`,
      'data:text/javascript,',
      '/wasm/',
      '',
    ]) {
      const { responses, login } = await startWorker();
      login(url);
      await vi.waitFor(() =>
        expect(responses).toEqual([{ id: 1, ok: false, code: 'invalid-request' }]),
      );
    }
    expect(loadCore).not.toHaveBeenCalled();
  });
});
