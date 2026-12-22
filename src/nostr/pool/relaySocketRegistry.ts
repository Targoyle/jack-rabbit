import { connectBackoffDelay, HUNG_HANDSHAKE_WAIT_MS } from '@/nostr/pool/backoff';

import type { ProbeOutcome } from '@/nostr/pool/socketProbe';

/** A socket the registry can track. */
export type TrackedSocket = {
  /** The socket is still CONNECTING or OPEN. */
  isLive(): boolean;
  /** The relay stopped waiting for the socket, but its handshake is still running. */
  isReleased(): boolean;
  /** The relay stopped waiting: finish the handshake without it. */
  release(): void;
  /** Stop using the socket: close it and ignore any later events. */
  abandon(): void;
  /**
   * Checks that the relay still answers, and closes the socket if it does not.
   * Undefined unless the socket is OPEN.
   */
  probe(): Promise<ProbeOutcome> | undefined;
};

type RelayEntry = {
  current: TrackedSocket | null;
  /** Set only while `handOver` runs. */
  opened: WebSocket | undefined;
  failureCount: number;
  nextAttemptAt: number;
};

/** A read-only copy of what the registry knows about one relay. */
export type RelaySnapshot = {
  url: string;
  /** The tracked socket is still CONNECTING or OPEN. */
  live: boolean;
  /** The relay stopped waiting for the socket, but its handshake is still running. */
  released: boolean;
  failureCount: number;
  /** Time until a new attempt is allowed. 0 if it is allowed now. */
  retryInMs: number;
};

/**
 * Per-relay-URL bookkeeping for live sockets and connection backoff.
 * It has no timers and no sockets, so it can be tested with plain numbers.
 */
export class RelaySocketRegistry {
  private entries = new Map<string, RelayEntry>();

  /**
   * Called when a released socket opened after all. It should connect the relay
   * again before it returns, so that the new attempt takes the opened socket.
   */
  onLateOpen: ((url: string) => void) | undefined;

  private entry(url: string): RelayEntry {
    let entry = this.entries.get(url);
    if (entry == null) {
      entry = { current: null, opened: undefined, failureCount: 0, nextAttemptAt: 0 };
      this.entries.set(url, entry);
    }
    return entry;
  }

  /**
   * Registers a socket as the one live socket for the URL.
   * Returns false while the relay is backing off or a released socket is still
   * in its handshake, in which case the socket must not be opened. Any other
   * live socket is abandoned first.
   */
  admit(url: string, socket: TrackedSocket, now: number): boolean {
    const entry = this.entry(url);
    const previous = entry.current;
    if (previous?.isReleased()) return false;
    if (previous != null && previous !== socket && previous.isLive()) {
      previous.abandon();
      entry.current = null;
      entry.failureCount += 1;
      entry.nextAttemptAt = now + connectBackoffDelay(entry.failureCount);
    }
    if (now < entry.nextAttemptAt) return false;
    entry.current = socket;
    return true;
  }

  /** A new attempt would be refused, so there is no point in starting one. */
  isWaiting(url: string, now: number): boolean {
    const entry = this.entries.get(url);
    if (entry == null) return false;
    return entry.current?.isReleased() === true || now < entry.nextAttemptAt;
  }

  /**
   * Offers the socket of a released attempt, which has just opened, to the next one.
   * Returns false when nobody took it, in which case the caller must close it.
   */
  handOver(url: string, opened: WebSocket): boolean {
    const entry = this.entry(url);
    entry.current = null;
    entry.opened = opened;
    this.onLateOpen?.(url);
    const taken = entry.opened == null;
    entry.opened = undefined;
    return taken;
  }

  /** Takes the socket being offered by `handOver`, if any, as the one live socket. */
  takeOpened(url: string, socket: TrackedSocket): WebSocket | undefined {
    const entry = this.entry(url);
    const { opened } = entry;
    if (opened == null) return undefined;
    entry.opened = undefined;
    entry.current = socket;
    return opened;
  }

  /** A socket opened: the relay is healthy, so drop the backoff. */
  noteOpened(url: string): void {
    const entry = this.entry(url);
    entry.failureCount = 0;
    entry.nextAttemptAt = 0;
  }

  /** A socket failed before opening: count it and start or grow the backoff. */
  noteFailed(url: string, socket: TrackedSocket, now: number): void {
    const entry = this.entry(url);
    if (entry.current === socket) entry.current = null;
    entry.failureCount += 1;
    entry.nextAttemptAt = now + connectBackoffDelay(entry.failureCount);
  }

  /** A socket was closed because its handshake hung: wait longer than after an error. */
  noteHung(url: string, socket: TrackedSocket, now: number): void {
    this.noteFailed(url, socket, now);
    const entry = this.entry(url);
    entry.nextAttemptAt = Math.max(entry.nextAttemptAt, now + HUNG_HANDSHAKE_WAIT_MS);
  }

  /** A socket closed normally after being open. */
  noteClosed(url: string, socket: TrackedSocket): void {
    const entry = this.entry(url);
    if (entry.current === socket) entry.current = null;
  }

  /** Probes every open socket. No socket is opened for it. */
  probeAll(): { url: string; outcome: Promise<ProbeOutcome> }[] {
    return [...this.entries].flatMap(([url, { current }]) => {
      const outcome = current?.probe();
      return outcome == null ? [] : [{ url, outcome }];
    });
  }

  /**
   * The network or the page came back: retry every relay immediately.
   * A released handshake may be from before that, so it is dropped.
   */
  resetBackoff(): void {
    this.entries.forEach((entry) => {
      if (entry.current?.isReleased()) {
        entry.current.abandon();
        entry.current = null;
      }
      entry.failureCount = 0;
      entry.nextAttemptAt = 0;
    });
  }

  /** Drops what is known about a relay, along with a socket that is left. */
  forget(url: string): void {
    this.entries.get(url)?.current?.abandon();
    this.entries.delete(url);
  }

  failureCount(url: string): number {
    return this.entries.get(url)?.failureCount ?? 0;
  }

  nextAttemptAt(url: string): number {
    return this.entries.get(url)?.nextAttemptAt ?? 0;
  }

  current(url: string): TrackedSocket | null {
    return this.entries.get(url)?.current ?? null;
  }

  /** Every relay the registry has seen, for diagnostics. */
  snapshot(now: number): RelaySnapshot[] {
    return [...this.entries].map(([url, { current, failureCount, nextAttemptAt }]) => ({
      url,
      live: current?.isLive() === true,
      released: current?.isReleased() === true,
      failureCount,
      retryInMs: Math.max(0, nextAttemptAt - now),
    }));
  }
}
