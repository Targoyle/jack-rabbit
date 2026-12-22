import { type SubCloser, type SubscribeManyParams } from 'nostr-tools/abstract-pool';
import { normalizeURL } from 'nostr-tools/utils';

export type ResumableSubscriptionOptions = {
  relays: string[];
  params: SubscribeManyParams;
  /** Subscribes on a single relay, connecting to it if necessary. */
  subscribe: (url: string, params: SubscribeManyParams) => SubCloser;
  isConnected: (url: string) => boolean;
  /** Runs the callback on the next connection. Returns a function that cancels it. */
  waitForConnection: (url: string, callback: () => void) => () => void;
  /** Marks the relay as in use until the returned function is called. */
  use: (url: string) => () => void;
};

/** Without duplicates and invalid URLs. */
export const normalizeRelays = (relays: string[]): string[] => {
  const urls = relays.flatMap((relay) => {
    try {
      return [normalizeURL(relay)];
    } catch (err) {
      console.error(`invalid relay URL: ${relay}`, err);
      return [];
    }
  });
  return [...new Set(urls)];
};

/**
 * Subscribes on several relays, and again on each relay that was reconnected.
 *
 * nostr-tools ends every subscription of a relay when its connection is lost.
 * This keeps one subscription per relay and replaces it after a reconnection,
 * until the caller closes it or the relay itself refuses the request.
 */
export const subscribeResumably = ({
  relays,
  params,
  subscribe,
  isConnected,
  waitForConnection,
  use,
}: ResumableSubscriptionOptions): SubCloser => {
  const urls = normalizeRelays(relays);
  const knownIds = new Set<string>();
  const eosed = new Set<string>();
  const ended = new Map<string, string>();
  /** How to stop what is going on for each relay: a subscription or a wait. */
  const stops = new Map<string, () => void>();
  const releases = new Map<string, () => void>();
  let closedByCaller = false;

  // A relay replays stored events after each reconnection, so this outlives them.
  const alreadyHaveEvent = (id: string): boolean => {
    if (params.alreadyHaveEvent?.(id)) return true;
    const known = knownIds.has(id);
    knownIds.add(id);
    return known;
  };

  const handleEose = (url: string) => {
    if (eosed.has(url)) return;
    eosed.add(url);
    if (eosed.size === urls.length) params.oneose?.();
  };

  const handleEnd = (url: string, reason: string) => {
    if (ended.has(url)) return;
    ended.set(url, reason);
    stops.delete(url);
    releases.get(url)?.();
    if (ended.size === urls.length) params.onclose?.([...ended.values()]);
  };

  const start = (url: string) => {
    const subscription = subscribe(url, {
      ...params,
      alreadyHaveEvent,
      oneose: () => handleEose(url),
      onclose: ([reason]) => {
        const connectionLost = !isConnected(url);
        if (!closedByCaller && connectionLost) {
          const cancel = waitForConnection(url, () => start(url));
          stops.set(url, () => {
            cancel();
            handleEnd(url, reason);
          });
        }
        // The caller may close everything in response, so report this last.
        handleEose(url);
        if (closedByCaller || !connectionLost) handleEnd(url, reason);
      },
    });
    stops.set(url, () => subscription.close());
  };

  urls.forEach((url) => {
    releases.set(url, use(url));
    start(url);
  });

  return {
    close: () => {
      closedByCaller = true;
      [...stops.values()].forEach((stop) => stop());
    },
  };
};
