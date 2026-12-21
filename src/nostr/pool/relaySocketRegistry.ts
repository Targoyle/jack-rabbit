import { connectBackoffDelay } from '@/nostr/pool/backoff';

/** A socket the registry can track. */
export type TrackedSocket = {
  /** The socket is still CONNECTING or OPEN. */
  isLive(): boolean;
  /** Stop using the socket: close it and ignore any later events. */
  abandon(): void;
};

type RelayEntry = {
  current: TrackedSocket | null;
  failureCount: number;
  nextAttemptAt: number;
};

/**
 * Per-relay-URL bookkeeping for live sockets and connection backoff.
 * It has no timers and no sockets, so it can be tested with plain numbers.
 */
export class RelaySocketRegistry {
  private entries = new Map<string, RelayEntry>();

  private entry(url: string): RelayEntry {
    let entry = this.entries.get(url);
    if (entry == null) {
      entry = { current: null, failureCount: 0, nextAttemptAt: 0 };
      this.entries.set(url, entry);
    }
    return entry;
  }

  /**
   * Registers a socket as the one live socket for the URL.
   * Returns false while the relay is backing off, in which case the socket
   * must not be opened. A previous live socket is abandoned first.
   */
  admit(url: string, socket: TrackedSocket, now: number): boolean {
    const entry = this.entry(url);
    const previous = entry.current;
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

  /** A socket closed normally after being open. */
  noteClosed(url: string, socket: TrackedSocket): void {
    const entry = this.entry(url);
    if (entry.current === socket) entry.current = null;
  }

  /** The browser came back online: retry every relay immediately. */
  resetBackoff(): void {
    this.entries.forEach((entry) => {
      entry.failureCount = 0;
      entry.nextAttemptAt = 0;
    });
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
}
