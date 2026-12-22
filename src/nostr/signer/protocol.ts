import { type Event as NostrEvent, type UnsignedEvent } from 'nostr-tools/pure';

/**
 * Messages between the main thread (signerWorkerClient.ts) and the signer
 * worker (signerWorker.ts).
 *
 * This list is the whole surface of the worker. There is deliberately no
 * request that returns key material and none that signs a digest chosen by the
 * caller: `signEvent` takes an event, and the worker computes its id.
 */

/** Where the secret key lives inside the worker. */
export type SignerBackendKind = 'wasm' | 'javascript';

export type LoginResult = {
  pubkey: string;
  backend: SignerBackendKind;
};

export type SignerRequestBody =
  | { type: 'login'; secret: ArrayBuffer; wasmBaseUrl: string }
  | { type: 'getPublicKey' }
  | { type: 'signEvent'; event: UnsignedEvent }
  | { type: 'nip04Encrypt'; pubkey: string; plaintext: string }
  | { type: 'nip04Decrypt'; pubkey: string; ciphertext: string }
  | { type: 'logout' };

export type SignerRequestType = SignerRequestBody['type'];

export type SignerRequest = { id: number } & SignerRequestBody;

export type SignerResults = {
  login: LoginResult;
  getPublicKey: string;
  signEvent: NostrEvent;
  nip04Encrypt: string;
  nip04Decrypt: string;
  logout: null;
};

export type SignerResponse =
  | { id: number; ok: true; result: SignerResults[SignerRequestType] }
  | { id: number; ok: false; code: SignerErrorCode };

// Only the code crosses the worker boundary, and every text here is fixed, so
// neither the key nor any other input can end up in an error message.
const errorMessages = {
  'invalid-request': 'the signer received a malformed request',
  'invalid-secret-key': 'the secret key is not valid',
  'no-session': 'the signer has no secret key',
  'invalid-event': 'the event to sign is malformed',
  'pubkey-mismatch': 'the event belongs to another public key',
  'encryption-failed': 'NIP-04 encryption failed',
  'decryption-failed': 'NIP-04 decryption failed',
  'session-lost': 'the signer failed and its secret key was discarded',
  timeout: 'the signer did not answer in time',
  'worker-unavailable': 'the signer worker could not be started',
} as const;

export type SignerErrorCode = keyof typeof errorMessages;

export class SignerError extends Error {
  constructor(readonly code: SignerErrorCode) {
    super(errorMessages[code]);
    this.name = 'SignerError';
  }
}

export const isSignerErrorCode = (value: unknown): value is SignerErrorCode =>
  typeof value === 'string' && Object.hasOwn(errorMessages, value);
