import { describe, expect, it, vi } from 'vitest';

import { RelaySocketRegistry, type TrackedSocket } from '@/nostr/pool/relaySocketRegistry';

const URL = 'wss://relay.example/';

const createSocket = (live = true) => {
  const state = { live };
  const socket: TrackedSocket = {
    isLive: () => state.live,
    abandon: vi.fn(() => {
      state.live = false;
    }),
  };
  return { socket, state };
};

describe('RelaySocketRegistry', () => {
  it('admits the first socket and keeps it as the current one', () => {
    const registry = new RelaySocketRegistry();
    const { socket } = createSocket();

    expect(registry.admit(URL, socket, 0)).toBe(true);
    expect(registry.current(URL)).toBe(socket);
  });

  it('abandons the previous live socket before admitting a new one', () => {
    const registry = new RelaySocketRegistry();
    const first = createSocket();
    const second = createSocket();

    expect(registry.admit(URL, first.socket, 0)).toBe(true);
    // Abandoning counts as a failure, so the immediate retry backs off.
    expect(registry.admit(URL, second.socket, 0)).toBe(false);
    expect(first.socket.abandon).toHaveBeenCalledTimes(1);
    expect(first.state.live).toBe(false);
    expect(registry.current(URL)).toBeNull();

    // After the backoff, the next attempt is admitted.
    expect(registry.admit(URL, second.socket, 2_000)).toBe(true);
    expect(registry.current(URL)).toBe(second.socket);
  });

  it('does not treat a closed socket as live', () => {
    const registry = new RelaySocketRegistry();
    const closed = createSocket(false);
    registry.admit(URL, closed.socket, 0);
    registry.noteClosed(URL, closed.socket);

    const fresh = createSocket();
    expect(registry.admit(URL, fresh.socket, 0)).toBe(true);
    expect(closed.socket.abandon).not.toHaveBeenCalled();
  });

  it('drops the backoff once a socket opens', () => {
    const registry = new RelaySocketRegistry();
    const { socket } = createSocket();

    registry.admit(URL, socket, 1_000);
    registry.noteFailed(URL, socket, 1_000);
    expect(registry.failureCount(URL)).toBe(1);
    expect(registry.nextAttemptAt(URL)).toBe(3_000);

    registry.noteOpened(URL);
    expect(registry.failureCount(URL)).toBe(0);
    expect(registry.nextAttemptAt(URL)).toBe(0);
  });

  it('grows the wait exponentially on repeated failures', () => {
    const registry = new RelaySocketRegistry();
    const { socket } = createSocket();

    registry.noteFailed(URL, socket, 1_000);
    expect(registry.nextAttemptAt(URL)).toBe(3_000);
    registry.noteFailed(URL, socket, 3_000);
    expect(registry.nextAttemptAt(URL)).toBe(7_000);
    registry.noteFailed(URL, socket, 7_000);
    expect(registry.nextAttemptAt(URL)).toBe(15_000);
    expect(registry.failureCount(URL)).toBe(3);
  });

  it('clears all backoff when the browser comes back online', () => {
    const registry = new RelaySocketRegistry();
    const { socket } = createSocket();
    const other = createSocket();

    registry.noteFailed(URL, socket, 1_000);
    registry.noteFailed('wss://other.example/', other.socket, 1_000);
    registry.resetBackoff();

    expect(registry.failureCount(URL)).toBe(0);
    expect(registry.nextAttemptAt(URL)).toBe(0);
    expect(registry.nextAttemptAt('wss://other.example/')).toBe(0);
  });

  it('releases the current socket on a normal close without a backoff', () => {
    const registry = new RelaySocketRegistry();
    const { socket } = createSocket();

    registry.admit(URL, socket, 0);
    registry.noteClosed(URL, socket);

    expect(registry.current(URL)).toBeNull();
    expect(registry.failureCount(URL)).toBe(0);
    expect(registry.nextAttemptAt(URL)).toBe(0);
  });

  it('ignores a close from a socket that is no longer current', () => {
    const registry = new RelaySocketRegistry();
    const first = createSocket();
    const second = createSocket();

    registry.admit(URL, first.socket, 0);
    registry.noteOpened(URL);
    registry.noteClosed(URL, first.socket);
    registry.admit(URL, second.socket, 0);

    registry.noteClosed(URL, first.socket);
    expect(registry.current(URL)).toBe(second.socket);
  });
});
