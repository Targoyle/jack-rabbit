import * as nip04 from 'nostr-tools/nip04';
import { finalizeEvent, getPublicKey, type UnsignedEvent } from 'nostr-tools/pure';

import decodeNip19 from '@/nostr/decodeNip19';
import { type SignerBackendKind } from '@/nostr/signer/protocol';
import { type SignerExports } from '@/wasm/signerModule';

/**
 * Holds one secret key and uses it. Runs only inside the signer worker.
 *
 * Expected failures (an invalid key, a malformed payload, no session) return
 * undefined. An exception means the backend itself broke, and the caller must
 * treat the session as lost.
 */
export type SignerBackend = {
  readonly kind: SignerBackendKind;
  /**
   * Starts a session and returns the public key. Ends any previous session and
   * wipes `secret` (ASCII bytes of an nsec or of 64 hex digits) in every case.
   */
  login: (secret: Uint8Array) => string | undefined;
  logout: () => void;
  /** Returns the signature for `event`, whose hash is `id`. */
  signEvent: (event: UnsignedEvent, id: string) => string | undefined;
  nip04Encrypt: (pubkey: string, plaintext: string) => Promise<string | undefined>;
  nip04Decrypt: (pubkey: string, ciphertext: string) => Promise<string | undefined>;
};

const hexToBytes = (hex: string): Uint8Array =>
  Uint8Array.from({ length: hex.length / 2 }, (_, i) =>
    Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16),
  );

const bytesToHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

const randomBytes = (length: number): Uint8Array => crypto.getRandomValues(new Uint8Array(length));

/** The key and everything derived from it stay in the memory of the wasm instance. */
export const createWasmBackend = (signer: SignerExports): SignerBackend => ({
  kind: 'wasm',
  login: (secret) => {
    try {
      return signer.signerLogin(secret);
    } finally {
      secret.fill(0);
    }
  },
  logout: () => signer.signerLogout(),
  signEvent: (_event, id) => {
    const signature = signer.signerSign(hexToBytes(id), randomBytes(32));
    return signature == null ? undefined : bytesToHex(signature);
  },
  nip04Encrypt: async (pubkey, plaintext) =>
    signer.signerNip04Encrypt(hexToBytes(pubkey), plaintext, randomBytes(16)),
  nip04Decrypt: async (pubkey, ciphertext) =>
    signer.signerNip04Decrypt(hexToBytes(pubkey), ciphertext),
});

const parseSecretKey = (secret: Uint8Array): Uint8Array | undefined => {
  const text = String.fromCharCode(...secret);
  if (/^[0-9a-f]{64}$/i.test(text)) return hexToBytes(text);
  try {
    const decoded = decodeNip19(text);
    return decoded.type === 'nsec' && decoded.data.length === 32 ? decoded.data : undefined;
  } catch {
    // The error text of the decoder contains its input, so it must not leave this function.
    return undefined;
  }
};

/**
 * The fallback for environments without wasm, and the reference the wasm
 * backend is tested against. The key is a byte array inside the worker.
 *
 * It protects the key less than the wasm backend does: nostr-tools turns the
 * key into strings and BigInts, which JavaScript cannot wipe. They become
 * unreachable, and disappear with the worker when the session ends.
 */
export const createJavaScriptBackend = (): SignerBackend => {
  let key: Uint8Array | undefined;

  const logout = () => {
    key?.fill(0);
    key = undefined;
  };

  return {
    kind: 'javascript',
    login: (secret) => {
      logout();
      const candidate = parseSecretKey(secret);
      secret.fill(0);
      if (candidate == null) return undefined;
      try {
        const pubkey = getPublicKey(candidate);
        key = candidate;
        return pubkey;
      } catch {
        // Zero, or not below the order of the curve.
        candidate.fill(0);
        return undefined;
      }
    },
    logout,
    signEvent: ({ kind, created_at, tags, content }, id) => {
      if (key == null) return undefined;
      const signed = finalizeEvent({ kind, created_at, tags, content }, key);
      return signed.id === id ? signed.sig : undefined;
    },
    nip04Encrypt: async (pubkey, plaintext) => {
      if (key == null) return undefined;
      return nip04.encrypt(key, pubkey, plaintext).catch(() => undefined);
    },
    nip04Decrypt: async (pubkey, ciphertext) => {
      if (key == null) return undefined;
      return nip04.decrypt(key, pubkey, ciphertext).catch(() => undefined);
    },
  };
};
