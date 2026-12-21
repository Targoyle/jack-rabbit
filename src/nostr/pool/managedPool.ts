import { AbstractSimplePool } from 'nostr-tools/abstract-pool';
import { type AbstractRelay } from 'nostr-tools/abstract-relay';
import { normalizeURL } from 'nostr-tools/utils';

/**
 * A pool that also cleans up the socket of a failed connection attempt.
 * nostr-tools' relay clears its connection promise on timeout but leaves the
 * WebSocket open, so every retry used to add one more socket.
 */
export class ManagedPool extends AbstractSimplePool {
  override async ensureRelay(
    url: string,
    params?: { connectionTimeout?: number },
  ): Promise<AbstractRelay> {
    try {
      return await super.ensureRelay(url, params);
    } catch (err) {
      // Closing the relay closes its socket; the managed WebSocket then starts
      // the backoff for this URL.
      this.relays.get(normalizeURL(url))?.close();
      throw err;
    }
  }
}
