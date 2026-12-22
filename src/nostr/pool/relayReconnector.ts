import { connectBackoffDelay } from '@/nostr/pool/backoff';

/** A connection that lasted this long counts as stable, so the next wait is short again. */
export const STABLE_CONNECTION_MS = 60_000;

type RelayState = {
  /** Callbacks to run once the relay is connected again. */
  waiting: Set<() => void>;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** Reconnections scheduled since the relay was last stable. */
  attempts: number;
  connectedAt: number | undefined;
};

/**
 * Reconnects the relays that somebody is waiting for.
 * There is one timer per relay however many callbacks wait, and none when
 * nobody waits, so an unused relay is left disconnected.
 */
export class RelayReconnector {
  private readonly states = new Map<string, RelayState>();

  private readonly connect: (url: string) => Promise<unknown>;

  /** `connect` must end in `noteConnected` when it succeeds. */
  constructor(connect: (url: string) => Promise<unknown>) {
    this.connect = connect;
  }

  /** Runs the callback on the next connection. Returns a function that cancels it. */
  waitForConnection(url: string, callback: () => void): () => void {
    let state = this.states.get(url);
    if (state == null) {
      state = { waiting: new Set(), timer: undefined, attempts: 0, connectedAt: undefined };
      this.states.set(url, state);
    }
    const { waiting } = state;
    waiting.add(callback);
    this.schedule(url, state);
    return () => {
      waiting.delete(callback);
    };
  }

  /** The relay is connected, whoever asked for it. */
  noteConnected(url: string): void {
    const state = this.states.get(url);
    if (state == null) return;
    clearTimeout(state.timer);
    state.timer = undefined;
    state.connectedAt ??= Date.now();
    const callbacks = [...state.waiting];
    state.waiting.clear();
    callbacks.forEach((callback) => callback());
  }

  /**
   * Skips the current waits, e.g. because the network is back.
   * Returns how many relays it reconnects.
   */
  retryNow(): number {
    return [...this.states.keys()].filter((url) => this.retryRelayNow(url)).length;
  }

  /** Returns false if nobody waits for the relay, or it is being connected already. */
  retryRelayNow(url: string): boolean {
    const state = this.states.get(url);
    if (state == null) return false;
    // Also for an attempt under way, so that a short wait follows if it fails.
    state.attempts = 0;
    if (state.timer == null) return false;
    clearTimeout(state.timer);
    const wanted = state.waiting.size > 0;
    this.attempt(url, state);
    return wanted;
  }

  /** Drops what is known about a relay that nobody waits for. */
  forget(url: string): void {
    clearTimeout(this.states.get(url)?.timer);
    this.states.delete(url);
  }

  private schedule(url: string, state: RelayState): void {
    if (state.timer != null) return;
    if (state.connectedAt != null && Date.now() - state.connectedAt >= STABLE_CONNECTION_MS) {
      state.attempts = 0;
    }
    state.connectedAt = undefined;
    state.attempts += 1;
    state.timer = setTimeout(() => this.attempt(url, state), connectBackoffDelay(state.attempts));
  }

  private attempt(url: string, state: RelayState): void {
    state.timer = undefined;
    if (state.waiting.size === 0) return;
    this.connect(url).catch(() => {
      if (state.waiting.size > 0) this.schedule(url, state);
    });
  }
}
