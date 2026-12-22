import { createEffect, createRoot, createSignal } from 'solid-js';

import { type AbstractRelay } from 'nostr-tools/abstract-relay';
import { normalizeURL } from 'nostr-tools/utils';
import { initNostrWasm, type Nostr } from 'nostr-wasm';

import useConfig from '@/core/useConfig';
import { lifecycleLog } from '@/fork/feedback/lifecycleLog';
import { EventVerification } from '@/nostr/pool/eventVerification';
import { ManagedPool } from '@/nostr/pool/managedPool';
import { createManagedWebSocket } from '@/nostr/pool/managedWebSocket';
import { pageLifecycle } from '@/nostr/pool/pageLifecycle';
import { RelaySocketRegistry } from '@/nostr/pool/relaySocketRegistry';

class Pool extends ManagedPool {
  getRelay(relayUrl: string): AbstractRelay | undefined {
    return this.relays.get(normalizeURL(relayUrl));
  }
}

// Signature verification runs in workers (see pool/eventVerification.ts).
// The main-thread nostr-wasm instance stays as the synchronous fallback for
// when no worker can check an event.
let mainThreadNostrWasm: Nostr | undefined;
initNostrWasm()
  .then((nw) => {
    mainThreadNostrWasm = nw;
  })
  .catch((err) => console.error(err));

/** Outside the pool so that the bug report can read its bookkeeping. */
export const relaySocketRegistry = new RelaySocketRegistry();

const createPool = () => {
  const registry = relaySocketRegistry;
  const onlineTarget = typeof window === 'undefined' ? undefined : window;
  const verification = new EventVerification({
    mainThreadVerifier: () => {
      const nw = mainThreadNostrWasm;
      return nw == null ? undefined : (event) => nw.verifyEvent(event);
    },
  });
  // This listens to `online` first, so the pool below retries without the old backoff.
  const ManagedWebSocket = createManagedWebSocket({
    registry,
    onlineTarget,
    createMessageGate: (deliver) => verification.createGate(deliver),
  });
  const newPool = new Pool({
    verifyEvent: verification.verifyEvent,
    websocketImplementation: ManagedWebSocket as unknown as typeof WebSocket,
    registry,
    onlineTarget,
    pageLifecycle,
    onConnectionCheck: (result) => lifecycleLog.recordCheck(result),
  });
  newPool.trackRelays = true;
  return newPool;
};

const [pool] = createRoot(() => createSignal<Pool>(createPool()));

// Other relays, such as those removed from the settings, are disconnected when unused.
createRoot(() => {
  const { config } = useConfig();
  createEffect(() => pool().keepRelays(config().relayUrls));
});

const usePool = () => pool;

export default usePool;
