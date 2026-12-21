import { type Event as NostrEvent, type VerifiedEvent } from 'nostr-tools/pure';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ManagedPool } from '@/nostr/pool/managedPool';
import { createManagedWebSocket } from '@/nostr/pool/managedWebSocket';
import { RelaySocketRegistry } from '@/nostr/pool/relaySocketRegistry';

const RELAY_URL = 'wss://relay.example/';
const CONNECTION_TIMEOUT_MS = 4400;
const BACKOFF_INITIAL_MS = 2000;

const acceptAllEvents = (() => true) as unknown as (event: NostrEvent) => event is VerifiedEvent;

// A WebSocket that only changes state when the test tells it to.
class FakeWebSocket {
  static instances: FakeWebSocket[] = [];

  readonly url: string;

  closed = false;

  sent: string[] = [];

  onopen: ((ev: Event) => void) | null = null;

  onerror: ((ev: Event) => void) | null = null;

  onclose: ((ev: Event) => void) | null = null;

  onmessage: ((ev: MessageEvent) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.onclose?.(new Event('close'));
  }

  static live(): FakeWebSocket[] {
    return FakeWebSocket.instances.filter((ws) => !ws.closed);
  }

  // Test controls, acting as the browser would.
  open() {
    this.onopen?.(new Event('open'));
  }

  fail(message = 'socket failed') {
    this.onerror?.({ message } as unknown as Event);
  }

  receive(data: string) {
    this.onmessage?.({ data } as MessageEvent);
  }
}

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
  });
  return { pool, registry };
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
  it('closes every socket whose connection attempt timed out', async () => {
    const { pool } = createTestPool();

    for (let i = 0; i < 3; i += 1) {
      const attempt = pool.ensureRelay(RELAY_URL).catch(() => undefined);
      await vi.advanceTimersByTimeAsync(CONNECTION_TIMEOUT_MS);
      await attempt;
      expect(FakeWebSocket.live()).toHaveLength(0);
      // Let the backoff expire before the next attempt.
      await vi.advanceTimersByTimeAsync(60_000);
    }

    expect(FakeWebSocket.instances).toHaveLength(3);
    expect(FakeWebSocket.instances.every((ws) => ws.closed)).toBe(true);
  });

  it('ignores late events from an abandoned socket', async () => {
    const { pool } = createTestPool();

    const first = pool.ensureRelay(RELAY_URL).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(CONNECTION_TIMEOUT_MS);
    await first;

    // Retrying inside the backoff window creates no real socket.
    const second = pool.ensureRelay(RELAY_URL).catch(() => undefined);
    await flushMicrotasks();
    await second;
    expect(FakeWebSocket.instances).toHaveLength(1);

    // The abandoned socket opens late: the relay must not become connected,
    // and the timeout of the newer attempt must stay armed.
    FakeWebSocket.instances[0].open();
    expect([...pool.listConnectionStatus().values()]).toEqual([false]);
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

    const first = pool.ensureRelay(RELAY_URL).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(CONNECTION_TIMEOUT_MS);
    await first;
    expect(registry.nextAttemptAt(RELAY_URL) - Date.now()).toBe(BACKOFF_INITIAL_MS);

    const blocked = pool.ensureRelay(RELAY_URL).catch(() => undefined);
    await flushMicrotasks();
    await blocked;

    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('doubles the backoff after each failed attempt', async () => {
    const { pool, registry } = createTestPool();
    const failAttempt = async () => {
      const attempt = pool.ensureRelay(RELAY_URL).catch(() => undefined);
      await vi.advanceTimersByTimeAsync(CONNECTION_TIMEOUT_MS);
      await attempt;
    };

    await failAttempt();
    expect(registry.failureCount(RELAY_URL)).toBe(1);
    expect(registry.nextAttemptAt(RELAY_URL) - Date.now()).toBe(2000);

    // Wait out the first backoff, then fail again.
    await vi.advanceTimersByTimeAsync(2000);
    await failAttempt();
    expect(registry.failureCount(RELAY_URL)).toBe(2);
    expect(registry.nextAttemptAt(RELAY_URL) - Date.now()).toBe(4000);
  });

  it('clears the backoff when the browser comes back online', async () => {
    const onlineTarget = new EventTarget();
    const { pool, registry } = createTestPool(onlineTarget);

    const first = pool.ensureRelay(RELAY_URL).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(CONNECTION_TIMEOUT_MS);
    await first;
    expect(registry.nextAttemptAt(RELAY_URL) - Date.now()).toBe(BACKOFF_INITIAL_MS);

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

    const failed = pool.ensureRelay(RELAY_URL).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(CONNECTION_TIMEOUT_MS);
    await failed;
    expect(registry.failureCount(RELAY_URL)).toBe(1);

    await vi.advanceTimersByTimeAsync(BACKOFF_INITIAL_MS);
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
