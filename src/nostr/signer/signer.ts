import '@/types/nostr.d';
import { type EventTemplate, type Event as NostrEvent } from 'nostr-tools/pure';

import { type SignerWorkerClient } from '@/nostr/signer/signerWorkerClient';

/** Which signer the user logged in with. */
export type SignerKind = 'nip07' | 'local';

/**
 * What the app needs from a signer. The caller must check the event it gets
 * back (see useCommands.ts), whichever signer it came from.
 */
export type Signer = {
  signEvent: (event: EventTemplate & { pubkey?: string }) => Promise<NostrEvent>;
  nip04Encrypt: (pubkey: string, plaintext: string) => Promise<string>;
  nip04Decrypt: (pubkey: string, ciphertext: string) => Promise<string>;
};

const windowNostr = () => {
  if (window.nostr == null) {
    throw new Error('NIP-07 implementation not found');
  }
  return window.nostr;
};

const windowNostrNip04 = () => {
  const { nip04 } = windowNostr();
  if (nip04 == null) {
    throw new Error('NIP-04 implementation not found');
  }
  return nip04;
};

/** The browser extension. */
export const nip07Signer: Signer = {
  signEvent: async (event) => windowNostr().signEvent(event),
  nip04Encrypt: async (pubkey, plaintext) => windowNostrNip04().encrypt(pubkey, plaintext),
  nip04Decrypt: async (pubkey, ciphertext) => windowNostrNip04().decrypt(pubkey, ciphertext),
};

/** The secret key held by the signer worker. */
export const createLocalSigner = (
  client: SignerWorkerClient,
  sessionPubkey: () => string | undefined,
): Signer => ({
  signEvent: async (event) => {
    // NIP-07 lets the caller leave out the public key. The worker does not.
    const pubkey = event.pubkey ?? sessionPubkey() ?? (await client.getPublicKey());
    return client.signEvent({ ...event, pubkey });
  },
  nip04Encrypt: (pubkey, plaintext) => client.nip04Encrypt(pubkey, plaintext),
  nip04Decrypt: (pubkey, ciphertext) => client.nip04Decrypt(pubkey, ciphertext),
});
