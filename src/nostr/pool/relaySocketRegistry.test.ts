import { describe, expect, it, vi } from 'vitest';

import { RelaySocketRegistry, type TrackedSocket } from '@/nostr/pool/relaySocketRegistry';

const URL = 'wss://relay.example/';

const createSocket = (live = true) => {
  const state = { live, released: false };
  const socket: TrackedSocket = {
    isLive: () => state.live,
    isReleased: () => state.released,
    release: () => {
      state.released = true;
    },
    abandon: vi.fn(() => {
      state.live = false;
      state.released = false;
    }),
    probe: () => (state.live && !state.released ? Promise.resolve('answered') : undefined),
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

  it('refuses new sockets while a released one is still in its handshake', () => {
    const registry = new RelaySocketRegistry();
    const slow = createSocket();
    registry.admit(URL, slow.socket, 0);
    expect(registry.isWaiting(URL, 0)).toBe(false);

    slow.socket.release();
    expect(registry.isWaiting(URL, 0)).toBe(true);
    expect(registry.admit(URL, createSocket().socket, 0)).toBe(false);
    expect(slow.socket.abandon).not.toHaveBeenCalled();
    expect(registry.failureCount(URL)).toBe(0);
  });

  it('hands an opened socket to the first taker only', () => {
    const registry = new RelaySocketRegistry();
    const opened = {} as WebSocket;
    const taker = createSocket();
    const late = createSocket();
    registry.onLateOpen = (url) => {
      expect(registry.takeOpened(url, taker.socket)).toBe(opened);
      expect(registry.takeOpened(url, late.socket)).toBeUndefined();
    };

    expect(registry.handOver(URL, opened)).toBe(true);
    expect(registry.current(URL)).toBe(taker.socket);
  });

  it('keeps no opened socket that nobody took', () => {
    const registry = new RelaySocketRegistry();

    expect(registry.handOver(URL, {} as WebSocket)).toBe(false);
    expect(registry.takeOpened(URL, createSocket().socket)).toBeUndefined();
  });

  it('abandons released sockets when the browser comes back online', () => {
    const registry = new RelaySocketRegistry();
    const released = createSocket();
    const open = createSocket();
    registry.admit(URL, released.socket, 0);
    released.socket.release();
    registry.admit('wss://other.example/', open.socket, 0);

    registry.resetBackoff();

    expect(released.socket.abandon).toHaveBeenCalledTimes(1);
    expect(registry.current(URL)).toBeNull();
    expect(open.socket.abandon).not.toHaveBeenCalled();
    expect(registry.current('wss://other.example/')).toBe(open.socket);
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

  it('takes a snapshot of every relay without changing it', () => {
    const registry = new RelaySocketRegistry();
    const slow = createSocket();
    const failed = createSocket();
    registry.admit(URL, slow.socket, 0);
    slow.socket.release();
    registry.admit('wss://other.example/', failed.socket, 0);
    registry.noteFailed('wss://other.example/', failed.socket, 1_000);

    expect(registry.snapshot(1_500)).toEqual([
      { url: URL, live: true, released: true, failureCount: 0, retryInMs: 0 },
      {
        url: 'wss://other.example/',
        live: false,
        released: false,
        failureCount: 1,
        retryInMs: 1_500,
      },
    ]);
    // The wait is over, and never reported as negative.
    expect(registry.snapshot(10_000)[1].retryInMs).toBe(0);
    expect(registry.current(URL)).toBe(slow.socket);
    expect(slow.socket.abandon).not.toHaveBeenCalled();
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
