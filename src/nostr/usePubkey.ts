import '@/types/nostr.d';
import { createRoot, createSignal, onMount, type Accessor } from 'solid-js';

import { localSession, signerKind } from '@/nostr/signer/signerStore';

let asking = false;
const [pubkey, setPubkey] = createRoot(() => createSignal<string | undefined>(undefined));

// TODO 失敗したときに通知等を表示したい
const usePubkey = (): Accessor<string | undefined> => {
  onMount(() => {
    // The local signer already told us the public key.
    if (signerKind() === 'local') return;
    if (pubkey() != null) return;

    let count = 0;
    const intervalId = setInterval(() => {
      if (count >= 20) {
        clearInterval(intervalId);
        if (pubkey() == null) {
          if (window.nostr == null) {
            throw new Error('Failed to obtain public key: Timeout. window.nostr is not defined.');
          }
          throw new Error('Failed to obtain public key: Timeout');
        }
        return;
      }

      if (window.nostr != null && pubkey() == null && !asking) {
        asking = true;
        window.nostr
          .getPublicKey()
          .then((key) => {
            clearInterval(intervalId);
            setPubkey(key);
          })
          .catch((err) => console.error('failed to obtain public key: ', err))
          .finally(() => {
            asking = false;
          });
      }
      count += 1;
    }, 200);
  });

  return () => (signerKind() === 'local' ? localSession()?.pubkey : pubkey());
};

export default usePubkey;
