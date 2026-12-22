import { SignerError, type SignerRequest, type SignerResponse } from '@/nostr/signer/protocol';
import {
  createJavaScriptBackend,
  createWasmBackend,
  type SignerBackend,
} from '@/nostr/signer/signerBackend';
import { SignerHandler } from '@/nostr/signer/signerHandler';
import sleep from '@/utils/sleep';
import { detectWasmFeatures } from '@/wasm/capabilities';
import { hasSignerExports, loadCore } from '@/wasm/loader';

/**
 * Worker entry point for the signer that holds the user's secret key.
 *
 * The key stays in this worker: inside its own wasm instance when wasm is
 * available, in a byte array otherwise. See protocol.ts for the messages and
 * docs/local-signer.md for what this boundary protects against.
 */

const WASM_LOAD_TIMEOUT_MS = 10_000;

const scope = self as unknown as {
  location: { origin: string };
  postMessage: (message: SignerResponse) => void;
  onmessage: ((ev: MessageEvent<SignerRequest>) => void) | null;
};

const loadBackend = async (wasmBaseUrl: string): Promise<SignerBackend> => {
  const baseUrl = URL.canParse(wasmBaseUrl) ? new URL(wasmBaseUrl) : undefined;
  // The code loaded from here can read the memory that holds the key.
  if (
    baseUrl == null ||
    !['https:', 'http:'].includes(baseUrl.protocol) ||
    baseUrl.origin !== scope.location.origin
  ) {
    throw new SignerError('invalid-request');
  }

  const loaded = await Promise.race([
    loadCore({ baseUrl, support: detectWasmFeatures() }),
    sleep(WASM_LOAD_TIMEOUT_MS).then(() => undefined),
  ]);
  return loaded != null && hasSignerExports(loaded.core)
    ? createWasmBackend(loaded.core)
    : createJavaScriptBackend();
};

const handler = new SignerHandler(loadBackend);

scope.onmessage = (ev) => {
  void handler.handle(ev.data).then((response) => {
    if (response != null) scope.postMessage(response);
  });
};
