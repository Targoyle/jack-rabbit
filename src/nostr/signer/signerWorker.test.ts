import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type SignerRequest, type SignerResponse } from '@/nostr/signer/protocol';
import { alice, asciiBytes } from '@/nostr/signer/signerTestKeys';
import { type SignerExports } from '@/wasm/signerModule';

const origin = 'https://example.com';

const loadSigner = vi.fn<(baseUrl: URL) => Promise<SignerExports | undefined>>();

vi.mock('@/wasm/signerModule', () => ({ loadSigner }));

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

const signer: SignerExports = {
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
    loadSigner.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps the key in wasm when the signer module loads', async () => {
    loadSigner.mockResolvedValue(signer);
    const { responses, login } = await startWorker();
    login(`${origin}/wasm/`);
    await vi.waitFor(() => expect(responses).toEqual(loggedInWith('wasm')));
    expect(loadSigner.mock.calls[0][0].href).toBe(`${origin}/wasm/`);
  });

  it('falls back to JavaScript when the signer module cannot be loaded', async () => {
    loadSigner.mockResolvedValue(undefined);
    const { responses, login } = await startWorker();
    login(`${origin}/wasm/`);
    await vi.waitFor(() => expect(responses).toEqual(loggedInWith('javascript')));
  });

  it('does not wait for the wasm module forever', async () => {
    loadSigner.mockReturnValue(new Promise(() => {}));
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
    expect(loadSigner).not.toHaveBeenCalled();
  });
});
