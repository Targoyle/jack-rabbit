import { HUNG_HANDSHAKE_WAIT_MS } from '@/nostr/pool/backoff';
import { HANDSHAKE_LIMIT_MS } from '@/nostr/pool/managedWebSocket';

import type { PageLifecycleEvent } from '@/nostr/pool/pageLifecycle';
import type { RelayReconnector } from '@/nostr/pool/relayReconnector';
import type { RelaySocketRegistry } from '@/nostr/pool/relaySocketRegistry';
import type { ProbeOutcome } from '@/nostr/pool/socketProbe';

/**
 * Looking at another tab for less than this triggers no check. No retry waits
 * longer than 60 s, and a freeze or a sleep in the meantime has its own event.
 */
export const HIDDEN_CHECK_MS = 60_000;

/**
 * The shortest time between two checks. A check clears the retry waits, so this
 * keeps a hanging handshake as far from the next one as they usually are.
 */
export const CHECK_INTERVAL_MS = HANDSHAKE_LIMIT_MS + HUNG_HANDSHAKE_WAIT_MS;

export type ConnectionCheckResult = {
  /** Relays without a connection that somebody waits for, or that lost it during the check. */
  closed: number;
  /** Sockets that looked open and were asked for an answer. */
  probed: number;
  /** Probed sockets that did not answer, and were closed for it. */
  unanswered: number;
};

export type ConnectionCheckerOptions = {
  registry: RelaySocketRegistry;
  reconnector: RelayReconnector;
  onChecked?: (result: ConnectionCheckResult) => void;
};

/** The page or the network was away, so connections may have died unnoticed. */
const needsCheck = (event: PageLifecycleEvent): boolean => {
  switch (event.type) {
    case 'resume':
    case 'pageshow persisted':
    case 'timer gap':
    case 'online':
      return true;
    case 'visible':
      return event.hiddenMs >= HIDDEN_CHECK_MS;
    default:
      return false;
  }
};

/**
 * Checks every relay connection when the page comes back. Missing connections
 * are made again at once, and open sockets that no longer reach their relay
 * are closed, so that they are replaced in the same way.
 */
export class ConnectionChecker {
  private readonly registry: RelaySocketRegistry;

  private readonly reconnector: RelayReconnector;

  private readonly onChecked: ((result: ConnectionCheckResult) => void) | undefined;

  private lastCheckAt = -Infinity;

  constructor({ registry, reconnector, onChecked }: ConnectionCheckerOptions) {
    this.registry = registry;
    this.reconnector = reconnector;
    this.onChecked = onChecked;
  }

  handle(event: PageLifecycleEvent): void {
    // Without a network every probe would fail. The `online` event comes later.
    if (!needsCheck(event) || navigator.onLine === false) return;

    const now = Date.now();
    const elapsed = now - this.lastCheckAt;
    // Negative when the clock was set back.
    if (elapsed >= 0 && elapsed < CHECK_INTERVAL_MS) return;
    this.lastCheckAt = now;

    this.check().catch((err) => console.error('failed to check the relay connections', err));
  }

  private async check(): Promise<void> {
    this.registry.resetBackoff();
    const closed = this.reconnector.retryNow();
    const outcomes = await Promise.all(
      this.registry.probeAll().map(({ url, outcome }) => this.replaceIfLost(url, outcome)),
    );
    this.onChecked?.({
      closed: closed + outcomes.filter((outcome) => outcome === 'closed').length,
      probed: outcomes.length,
      unanswered: outcomes.filter((outcome) => outcome === 'unanswered').length,
    });
  }

  private async replaceIfLost(url: string, probe: Promise<ProbeOutcome>): Promise<ProbeOutcome> {
    const outcome = await probe;
    // By now the subscriptions of the lost connection wait for the next one.
    if (outcome !== 'answered') this.reconnector.retryRelayNow(url);
    return outcome;
  }
}
