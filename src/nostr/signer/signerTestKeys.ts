import { nsecEncode } from 'nostr-tools/nip19';
import { getPublicKey } from 'nostr-tools/pure';

/**
 * Keys for the signer tests, derived at runtime. No nsec string may appear in
 * a file (scripts/checkSecrets.mjs).
 */
const testKey = (byte: number) => {
  const bytes = new Uint8Array(32).fill(byte);
  return {
    bytes,
    hex: byte.toString(16).padStart(2, '0').repeat(32),
    nsec: nsecEncode(bytes),
    pubkey: getPublicKey(bytes),
  };
};

export const alice = testKey(0x11);
export const bob = testKey(0x22);

export const asciiBytes = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(text, (c) => c.charCodeAt(0));
