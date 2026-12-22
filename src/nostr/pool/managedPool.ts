import {
  AbstractSimplePool,
  type AbstractPoolConstructorOptions,
  type SubCloser,
  type SubscribeManyParams,
} from 'nostr-tools/abstract-pool';
import { type AbstractRelay } from 'nostr-tools/abstract-relay';
import { type Filter } from 'nostr-tools/filter';
import { normalizeURL } from 'nostr-tools/utils';

import { ConnectionChecker, type ConnectionCheckResult } from '@/nostr/pool/connectionChecker';
import { RelayReconnector } from '@/nostr/pool/relayReconnector';
import { RelayUsage } from '@/nostr/pool/relayUsage';
import { normalizeRelays, subscribeResumably } from '@/nostr/pool/resumableSubscription';

import type { PageLifecycle } from '@/nostr/pool/pageLifecycle';
import type { RelaySocketRegistry } from '@/nostr/pool/relaySocketRegistry';

export type ManagedPoolOptions = AbstractPoolConstructorOptions & {
  /** The registry that `websocketImplementation` was created with. */
  registry: RelaySocketRegistry;
  /** Target for the `online` event, usually `window`. */
  onlineTarget?: EventTarget;
  /** Tells when the page comes back, which is when the connections are checked. */
  pageLifecycle?: PageLifecycle;
  /** Receives the outcome of each of those checks. */
  onConnectionCheck?: (result: ConnectionCheckResult) => void;
};

/**
 * A pool that keeps track of the socket of a connection attempt that timed out,
 * that reconnects and resumes subscriptions when a relay drops the connection,
 * that checks the connections when the page comes back, and that disconnects
 * the relays that are no longer needed.
 */
export class ManagedPool extends AbstractSimplePool {
  private readonly reconnector = new RelayReconnector((url) => this.ensureRelay(url));

  private readonly usage = new RelayUsage((url) => this.disconnect(url));

  private readonly registry: RelaySocketRegistry;

  constructor({
    registry,
    onlineTarget,
    pageLifecycle,
    onConnectionCheck,
    ...options
  }: ManagedPoolOptions) {
    super(options);
    this.registry = registry;
    // A handshake finished after its attempt had timed out: connect with it.
    registry.onLateOpen = (url) => {
      this.ensureRelay(url).catch((err) => console.error(`failed to connect to ${url}`, err));
    };
    onlineTarget?.addEventListener('online', () => this.reconnector.retryNow());
    const checker = new ConnectionChecker({
      registry,
      reconnector: this.reconnector,
      onChecked: onConnectionCheck,
    });
    pageLifecycle?.subscribe((event) => checker.handle(event));
  }

  override async ensureRelay(
    url: string,
    params?: { connectionTimeout?: number },
  ): Promise<AbstractRelay> {
    const relayUrl = normalizeURL(url);
    const endUse = this.usage.use(relayUrl);
    try {
      return await this.connect(relayUrl, params);
    } finally {
      endUse();
    }
  }

  /**
   * nostr-tools' relay clears its connection promise on timeout but leaves the
   * WebSocket open, so every retry used to add one more socket. Here the socket
   * is released instead: it may still finish its handshake, within a limit, and
   * no other socket is opened for the relay in the meantime.
   */
  private async connect(
    url: string,
    params?: { connectionTimeout?: number },
  ): Promise<AbstractRelay> {
    // nostr-tools' relay keeps a rejected connection promise until its timeout
    // passes. A refused attempt must not leave one, or the relay could not take
    // a socket that opens in the meantime.
    if (this.registry.isWaiting(url, Date.now())) throw new Error('websocket error');

    const connecting = super.ensureRelay(url, params);
    // The socket is created synchronously, so this is the one of this attempt.
    const socket = this.registry.current(url);
    let relay: AbstractRelay;
    try {
      relay = await connecting;
    } catch (err) {
      socket?.release();
      throw err;
    }
    this.reconnector.noteConnected(url);
    return relay;
  }

  /**
   * The relays that stay connected whether they are used or not, usually those of
   * the settings. Any other relay is disconnected some time after its last use.
   */
  keepRelays(relays: string[]): void {
    this.usage.keep(normalizeRelays(relays));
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
      use: (url) => this.usage.use(url),
    });
  }

  /**
   * nostr-tools' relay cannot connect again after `close()`, so the pool forgets
   * it as well. The next use starts over with a new one, without a retry wait.
   */
  private disconnect(url: string): void {
    this.relays.get(url)?.close();
    this.relays.delete(url);
    this.reconnector.forget(url);
    this.registry.forget(url);
  }
}
