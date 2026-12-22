import {
  verifyEvent,
  getEventHash,
  type Event as NostrEvent,
  type VerifiedEvent,
  type UnsignedEvent,
} from 'nostr-tools/pure';

import { activeSigner } from '@/nostr/signer/signerStore';
import usePool from '@/nostr/usePool';

export const signEvent = async (unsignedEvent: UnsignedEvent): Promise<VerifiedEvent> => {
  const id = getEventHash(unsignedEvent);
  const preSignedEvent: UnsignedEvent & { id: string } = { ...unsignedEvent, id };

  const signedEvent = await activeSigner().signEvent(preSignedEvent);

  if (!(signedEvent.id === id && verifyEvent(signedEvent))) {
    throw new Error('nostr.signEvent returned invalid data');
  }

  return signedEvent;
};

export const encrypt = async (pubkey: string, content: string): Promise<string> =>
  activeSigner().nip04Encrypt(pubkey, content);

export const decrypt = async (pubkey: string, encryptedContent: string): Promise<string> =>
  activeSigner().nip04Decrypt(pubkey, encryptedContent);

const useCommands = () => {
  const pool = usePool();

  const publishEvent = (relayUrls: string[], event: NostrEvent): Promise<void>[] =>
    relayUrls.map(async (relayUrl) => {
      const relay = await pool().ensureRelay(relayUrl);
      try {
        await relay.publish(event);
      } catch (err) {
        const reason = err instanceof Error ? err.message : JSON.stringify(err);
        console.warn(`failed to publish to ${relayUrl}: ${reason}`);
      }
    });

  const signAndPublishEvent = async (
    relayUrls: string[],
    unsignedEvent: UnsignedEvent,
  ): Promise<Promise<void>[]> => {
    const signedEvent = await signEvent(unsignedEvent);
    return publishEvent(relayUrls, signedEvent);
  };

  return {
    publishEvent,
    signAndPublishEvent,
  };
};

export default useCommands;
