import { createRoot, createSignal } from 'solid-js';

import { type AbstractRelay } from 'nostr-tools/abstract-relay';
import { normalizeURL } from 'nostr-tools/utils';
import { setNostrWasm, verifyEvent } from 'nostr-tools/wasm';
import { initNostrWasm } from 'nostr-wasm';

import { ManagedPool } from '@/nostr/pool/managedPool';
import { createManagedWebSocket } from '@/nostr/pool/managedWebSocket';
import { RelaySocketRegistry } from '@/nostr/pool/relaySocketRegistry';

class Pool extends ManagedPool {
  getRelay(relayUrl: string): AbstractRelay | undefined {
    return this.relays.get(normalizeURL(relayUrl));
  }
}

initNostrWasm()
  .then(setNostrWasm)
  .catch((err) => console.error(err));

const createPool = () => {
  const registry = new RelaySocketRegistry();
  const onlineTarget = typeof window === 'undefined' ? undefined : window;
  // This listens to `online` first, so the pool below retries without the old backoff.
  const ManagedWebSocket = createManagedWebSocket({ registry, onlineTarget });
  const newPool = new Pool({
    verifyEvent,
    websocketImplementation: ManagedWebSocket as unknown as typeof WebSocket,
    onlineTarget,
  });
  newPool.trackRelays = true;
  return newPool;
};

const [pool] = createRoot(() => createSignal<Pool>(createPool()));

const usePool = () => pool;

export default usePool;
