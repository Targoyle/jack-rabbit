import { type Event as NostrEvent, type VerifiedEvent } from 'nostr-tools/pure';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HUNG_HANDSHAKE_WAIT_MS } from '@/nostr/pool/backoff';
import { FakeWebSocket } from '@/nostr/pool/fakeWebSocket';
import { ManagedPool } from '@/nostr/pool/managedPool';
import { createManagedWebSocket, HANDSHAKE_LIMIT_MS } from '@/nostr/pool/managedWebSocket';
import { RelaySocketRegistry } from '@/nostr/pool/relaySocketRegistry';

const RELAY_URL = 'wss://relay.example/';
const CONNECTION_TIMEOUT_MS = 4400;
const BACKOFF_INITIAL_MS = 2000;

const acceptAllEvents = (() => true) as unknown as (event: NostrEvent) => event is VerifiedEvent;

const createTestPool = (onlineTarget?: EventTarget) => {
  const registry = new RelaySocketRegistry();
  const ManagedWebSocket = createManagedWebSocket({
    registry,
    webSocketImplementation: FakeWebSocket as unknown as typeof WebSocket,
    onlineTarget,
  });
  const pool = new ManagedPool({
    verifyEvent: acceptAllEvents,
    websocketImplementation: ManagedWebSocket as unknown as typeof WebSocket,
    registry,
  });
  return { pool, registry };
};

/** An attempt on a relay that never answers, until its socket is closed. */
const runUnansweredAttempt = async (pool: ManagedPool) => {
  const attempt = pool.ensureRelay(RELAY_URL).catch(() => undefined);
  await vi.advanceTimersByTimeAsync(HANDSHAKE_LIMIT_MS);
  await attempt;
};

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

describe('managed WebSocket', () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // Regression test for the reproduction: repeated timeouts used to leave one
  // unclosed socket per attempt.
  it('closes every socket whose handshake never finishes', async () => {
    const { pool } = createTestPool();

    for (let i = 0; i < 3; i += 1) {
      await runUnansweredAttempt(pool);
      expect(FakeWebSocket.live()).toHaveLength(0);
      // Let the backoff expire before the next attempt.
      await vi.advanceTimersByTimeAsync(60_000);
    }

    expect(FakeWebSocket.instances).toHaveLength(3);
    expect(FakeWebSocket.instances.every((ws) => ws.closed)).toBe(true);
  });

  it('ignores late events from a socket it has closed', async () => {
    const { pool } = createTestPool();
    await runUnansweredAttempt(pool);

    FakeWebSocket.instances[0].open();
    await flushMicrotasks();

    expect([...pool.listConnectionStatus().values()]).toEqual([false]);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('connects through a handshake that outlasts the connection timeout', async () => {
    const { pool, registry } = createTestPool();
    const attempt = pool.ensureRelay(RELAY_URL);
    const rejected = expect(attempt).rejects.toBe('connection timed out');
    await vi.advanceTimersByTimeAsync(CONNECTION_TIMEOUT_MS);
    await rejected;
    expect(FakeWebSocket.live()).toHaveLength(1);
    expect([...pool.listConnectionStatus().values()]).toEqual([false]);

    const [socket] = FakeWebSocket.instances;
    socket.open();
    await flushMicrotasks();

    expect([...pool.listConnectionStatus().values()]).toEqual([true]);
    expect(registry.failureCount(RELAY_URL)).toBe(0);
    const relay = await pool.ensureRelay(RELAY_URL);
    relay.subscribe([{ kinds: [1] }], {});
    await flushMicrotasks();
    expect(socket.sent.at(-1)).toContain('"REQ"');

    // The timers of the timed-out attempt must not touch the connection.
    await vi.advanceTimersByTimeAsync(120_000);
    expect(relay.connected).toBe(true);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(socket.closed).toBe(false);
  });

  it('fails fast while a slow handshake is pending, and still connects afterwards', async () => {
    const { pool } = createTestPool();
    const first = pool.ensureRelay(RELAY_URL).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(CONNECTION_TIMEOUT_MS);
    await first;

    await expect(pool.ensureRelay(RELAY_URL)).rejects.toThrow('websocket error');
    await expect(pool.ensureRelay(RELAY_URL)).rejects.toThrow('websocket error');
    expect(FakeWebSocket.instances).toHaveLength(1);

    FakeWebSocket.instances[0].open();
    await flushMicrotasks();
    expect([...pool.listConnectionStatus().values()]).toEqual([true]);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('backs off when a pending handshake fails after the connection timeout', async () => {
    const { pool, registry } = createTestPool();
    const first = pool.ensureRelay(RELAY_URL).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(CONNECTION_TIMEOUT_MS);
    await first;
    expect(registry.failureCount(RELAY_URL)).toBe(0);

    FakeWebSocket.instances[0].fail();
    expect(FakeWebSocket.live()).toHaveLength(0);
    expect(registry.failureCount(RELAY_URL)).toBe(1);
    expect(registry.nextAttemptAt(RELAY_URL) - Date.now()).toBe(BACKOFF_INITIAL_MS);

    // The handshake limit of the failed socket must not count a second failure.
    await vi.advanceTimersByTimeAsync(HANDSHAKE_LIMIT_MS);
    expect(registry.failureCount(RELAY_URL)).toBe(1);
  });

  // Another tab cannot connect to the same address while a handshake hangs.
  it('spends little time in handshakes with a relay that never answers', async () => {
    const { pool } = createTestPool();
    let pending = 0;
    const seconds = 600;
    for (let i = 0; i < seconds; i += 1) {
      pool.ensureRelay(RELAY_URL, { connectionTimeout: 11_000 }).catch(() => undefined);
      await vi.advanceTimersByTimeAsync(1_000);
      pending += FakeWebSocket.live().length;
    }

    expect(pending / seconds).toBeLessThan(0.25);
  });

  it('gives up on a hanging handshake before a longer connection timeout', async () => {
    const { pool, registry } = createTestPool();
    const attempt = pool.ensureRelay(RELAY_URL, { connectionTimeout: 11_000 });
    const rejected = expect(attempt).rejects.toBe('websocket error');
    await vi.advanceTimersByTimeAsync(HANDSHAKE_LIMIT_MS);
    await rejected;

    expect(FakeWebSocket.live()).toHaveLength(0);
    expect(registry.failureCount(RELAY_URL)).toBe(1);
  });

  it('closes a pending handshake when the caller closes the relay', async () => {
    const { pool } = createTestPool();
    const first = pool.ensureRelay(RELAY_URL).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(CONNECTION_TIMEOUT_MS);
    await first;

    pool.close([RELAY_URL]);
    expect(FakeWebSocket.live()).toHaveLength(0);

    FakeWebSocket.instances[0].open();
    await flushMicrotasks();
    expect([...pool.listConnectionStatus().values()]).toEqual([false]);
  });

  it('closes a socket that opens late when no pool takes it', async () => {
    const registry = new RelaySocketRegistry();
    const ManagedWebSocket = createManagedWebSocket({
      registry,
      webSocketImplementation: FakeWebSocket as unknown as typeof WebSocket,
    });
    const managed = new ManagedWebSocket(RELAY_URL);
    managed.onopen = vi.fn();
    managed.release();

    FakeWebSocket.instances[0].open();
    await flushMicrotasks();

    expect(managed.onopen).not.toHaveBeenCalled();
    expect(managed.isLive()).toBe(false);
    expect(FakeWebSocket.live()).toHaveLength(0);
  });

  it('replaces a pending handshake when the browser comes back online', async () => {
    const onlineTarget = new EventTarget();
    const { pool } = createTestPool(onlineTarget);
    const first = pool.ensureRelay(RELAY_URL).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(CONNECTION_TIMEOUT_MS);
    await first;

    // Its handshake was started on the previous network and may never finish.
    onlineTarget.dispatchEvent(new Event('online'));
    expect(FakeWebSocket.live()).toHaveLength(0);

    const retry = pool.ensureRelay(RELAY_URL);
    expect(FakeWebSocket.instances).toHaveLength(2);
    FakeWebSocket.instances[1].open();
    await retry;
    expect([...pool.listConnectionStatus().values()]).toEqual([true]);
  });

  it('keeps at most one live socket per relay URL', async () => {
    const { pool } = createTestPool();
    const liveCounts: number[] = [];

    for (let i = 0; i < 3; i += 1) {
      const attempt = pool.ensureRelay(RELAY_URL).catch(() => undefined);
      liveCounts.push(FakeWebSocket.live().length);
      await vi.advanceTimersByTimeAsync(CONNECTION_TIMEOUT_MS);
      await attempt;
      liveCounts.push(FakeWebSocket.live().length);
      await vi.advanceTimersByTimeAsync(60_000);
    }

    expect(Math.max(...liveCounts)).toBeLessThanOrEqual(1);
  });

  it('does not create a socket while backing off', async () => {
    const { pool, registry } = createTestPool();
    await runUnansweredAttempt(pool);
    expect(registry.nextAttemptAt(RELAY_URL) - Date.now()).toBe(HUNG_HANDSHAKE_WAIT_MS);

    const blocked = pool.ensureRelay(RELAY_URL).catch(() => undefined);
    await flushMicrotasks();
    await blocked;

    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('doubles the backoff after each failed attempt', async () => {
    const { pool, registry } = createTestPool();
    const failAttempt = async () => {
      const attempt = pool.ensureRelay(RELAY_URL).catch(() => undefined);
      FakeWebSocket.instances.at(-1)?.fail();
      await attempt;
    };

    await failAttempt();
    expect(registry.failureCount(RELAY_URL)).toBe(1);
    expect(registry.nextAttemptAt(RELAY_URL) - Date.now()).toBe(2000);

    // Wait until nostr-tools forgets the failed attempt, then fail again.
    await vi.advanceTimersByTimeAsync(CONNECTION_TIMEOUT_MS);
    await failAttempt();
    expect(registry.failureCount(RELAY_URL)).toBe(2);
    expect(registry.nextAttemptAt(RELAY_URL) - Date.now()).toBe(4000);
  });

  it('clears the backoff when the browser comes back online', async () => {
    const onlineTarget = new EventTarget();
    const { pool, registry } = createTestPool(onlineTarget);
    await runUnansweredAttempt(pool);
    expect(registry.nextAttemptAt(RELAY_URL) - Date.now()).toBe(HUNG_HANDSHAKE_WAIT_MS);

    onlineTarget.dispatchEvent(new Event('online'));
    expect(registry.nextAttemptAt(RELAY_URL)).toBe(0);

    const retry = pool.ensureRelay(RELAY_URL).catch(() => undefined);
    expect(FakeWebSocket.instances).toHaveLength(2);
    FakeWebSocket.instances[1].open();
    await retry;
    expect([...pool.listConnectionStatus().values()]).toEqual([true]);
  });

  it('closes a socket that errors before opening and ignores its late open', async () => {
    const { pool, registry } = createTestPool();

    const attempt = pool.ensureRelay(RELAY_URL).catch(() => undefined);
    const socket = FakeWebSocket.instances[0];
    socket.fail();
    await flushMicrotasks();
    await attempt;

    expect(socket.closed).toBe(true);
    expect(registry.failureCount(RELAY_URL)).toBe(1);

    socket.open();
    expect([...pool.listConnectionStatus().values()]).toEqual([false]);
  });

  it('resets the backoff after a successful open', async () => {
    const { pool, registry } = createTestPool();

    await runUnansweredAttempt(pool);
    expect(registry.failureCount(RELAY_URL)).toBe(1);

    await vi.advanceTimersByTimeAsync(HUNG_HANDSHAKE_WAIT_MS);
    const second = pool.ensureRelay(RELAY_URL);
    FakeWebSocket.instances[1].open();
    await second;
    expect(registry.failureCount(RELAY_URL)).toBe(0);

    FakeWebSocket.instances[1].close();
    await flushMicrotasks();

    // No backoff: the next attempt opens a socket right away.
    pool.ensureRelay(RELAY_URL).catch(() => undefined);
    expect(FakeWebSocket.instances).toHaveLength(3);
  });

  it('keeps healthy relays working: connect, subscribe, publish, reconnect', async () => {
    const { pool } = createTestPool();

    const attempt = pool.ensureRelay(RELAY_URL);
    const socket = FakeWebSocket.instances[0];
    socket.open();
    const relay = await attempt;
    expect(relay.connected).toBe(true);

    relay.subscribe([{ kinds: [1] }], {});
    await flushMicrotasks();
    expect(socket.sent.at(-1)).toContain('"REQ"');

    const event = {
      id: 'a'.repeat(64),
      pubkey: 'b'.repeat(64),
      created_at: 0,
      kind: 1,
      tags: [],
      content: 'hello',
      sig: 'c'.repeat(128),
    };
    const published = relay.publish(event);
    await flushMicrotasks();
    expect(socket.sent.at(-1)).toContain('"EVENT"');
    socket.receive(`["OK","${event.id}",true,""]`);
    await expect(published).resolves.toBe('');

    // A normal close must not start a backoff.
    socket.close();
    await flushMicrotasks();
    expect(relay.connected).toBe(false);

    const reconnect = pool.ensureRelay(RELAY_URL);
    expect(FakeWebSocket.instances).toHaveLength(2);
    FakeWebSocket.instances[1].open();
    await expect(reconnect).resolves.toBeDefined();
  });
});
