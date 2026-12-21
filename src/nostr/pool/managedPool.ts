import {
  AbstractSimplePool,
  type AbstractPoolConstructorOptions,
  type SubCloser,
  type SubscribeManyParams,
} from 'nostr-tools/abstract-pool';
import { type AbstractRelay } from 'nostr-tools/abstract-relay';
import { type Filter } from 'nostr-tools/filter';
import { normalizeURL } from 'nostr-tools/utils';

import { RelayReconnector } from '@/nostr/pool/relayReconnector';
import { subscribeResumably } from '@/nostr/pool/resumableSubscription';

export type ManagedPoolOptions = AbstractPoolConstructorOptions & {
  /** Target for the `online` event, usually `window`. */
  onlineTarget?: EventTarget;
};

/**
 * A pool that cleans up the socket of a failed connection attempt, and that
 * reconnects and resumes subscriptions when a relay drops the connection.
 */
export class ManagedPool extends AbstractSimplePool {
  private readonly reconnector = new RelayReconnector((url) => this.ensureRelay(url));

  constructor({ onlineTarget, ...options }: ManagedPoolOptions) {
    super(options);
    onlineTarget?.addEventListener('online', () => this.reconnector.retryNow());
  }

  /**
   * nostr-tools' relay clears its connection promise on timeout but leaves the
   * WebSocket open, so every retry used to add one more socket.
   */
  override async ensureRelay(
    url: string,
    params?: { connectionTimeout?: number },
  ): Promise<AbstractRelay> {
    let relay: AbstractRelay;
    try {
      relay = await super.ensureRelay(url, params);
    } catch (err) {
      // Closing the relay closes its socket; the managed WebSocket then starts
      // the backoff for this URL.
      this.relays.get(normalizeURL(url))?.close();
      throw err;
    }
    this.reconnector.noteConnected(normalizeURL(url));
    return relay;
  }

  override subscribeMany(
    relays: string[],
    filters: Filter[],
    params: SubscribeManyParams,
  ): SubCloser {
    return subscribeResumably({
      relays,
      params,
      subscribe: (url, relayParams) => super.subscribeMany([url], filters, relayParams),
      isConnected: (url) => this.relays.get(url)?.connected ?? false,
      waitForConnection: (url, callback) => this.reconnector.waitForConnection(url, callback),
    });
  }
}
