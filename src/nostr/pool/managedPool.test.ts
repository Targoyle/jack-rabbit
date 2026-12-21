import { type Event as NostrEvent, type VerifiedEvent } from 'nostr-tools/pure';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeWebSocket } from '@/nostr/pool/fakeWebSocket';
import { ManagedPool } from '@/nostr/pool/managedPool';
import { createManagedWebSocket } from '@/nostr/pool/managedWebSocket';
import { RelaySocketRegistry } from '@/nostr/pool/relaySocketRegistry';

const RELAY_A = 'wss://a.example/';
const RELAY_B = 'wss://b.example/';
const FIRST_RECONNECT_MS = 2_000;
const CONNECTION_TIMEOUT_MS = 4_400;
const FILTERS = [{ kinds: [1], limit: 25 }];

const acceptAllEvents = (() => true) as unknown as (event: NostrEvent) => event is VerifiedEvent;

const createTestPool = (onlineTarget?: EventTarget) => {
  const registry = new RelaySocketRegistry();
  const ManagedWebSocket = createManagedWebSocket({
    registry,
    webSocketImplementation: FakeWebSocket as unknown as typeof WebSocket,
    onlineTarget,
  });
  return new ManagedPool({
    verifyEvent: acceptAllEvents,
    websocketImplementation: ManagedWebSocket as unknown as typeof WebSocket,
    registry,
    onlineTarget,
  });
};

const noteEvent = (idChar: string): NostrEvent => ({
  id: idChar.repeat(64),
  pubkey: 'b'.repeat(64),
  created_at: 1,
  kind: 1,
  tags: [],
  content: idChar,
  sig: 'c'.repeat(128),
});

// setImmediate is not faked, so this lets promises and nostr-tools' message queue run.
const settle = async () => {
  for (let i = 0; i < 5; i += 1) {
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  }
};

const advance = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  await settle();
};

const latest = (url: string): FakeWebSocket => {
  const socket = FakeWebSocket.instances.filter((ws) => ws.url === url).at(-1);
  if (socket == null) throw new Error(`no socket for ${url}`);
  return socket;
};

const requests = (socket: FakeWebSocket): [string, string, ...unknown[]][] =>
  socket.sent
    .map((message) => JSON.parse(message) as [string, string, ...unknown[]])
    .filter(([type]) => type === 'REQ');

const sendToAll = (socket: FakeWebSocket, event: NostrEvent) => {
  requests(socket).forEach(([, id]) => socket.receive(JSON.stringify(['EVENT', id, event])));
};

const sendEose = (socket: FakeWebSocket) => {
  requests(socket).forEach(([, id]) => socket.receive(JSON.stringify(['EOSE', id])));
};

describe('subscriptions across disconnections', () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends the same request again after the relay drops the connection', async () => {
    const pool = createTestPool();
    const received: string[] = [];
    pool.subscribeMany([RELAY_A], FILTERS, { onevent: (event) => received.push(event.content) });
    latest(RELAY_A).open();
    await settle();
    sendToAll(latest(RELAY_A), noteEvent('1'));
    await settle();

    latest(RELAY_A).close();
    await advance(FIRST_RECONNECT_MS);
    expect(FakeWebSocket.instances).toHaveLength(2);
    latest(RELAY_A).open();
    await settle();

    expect(requests(latest(RELAY_A)).map(([, , ...filters]) => filters)).toEqual([FILTERS]);

    // The relay replays a known event and then the one missed while disconnected.
    sendToAll(latest(RELAY_A), noteEvent('1'));
    sendToAll(latest(RELAY_A), noteEvent('2'));
    await settle();
    expect(received).toEqual(['1', '2']);
  });

  it('reconnects once for all subscriptions of a relay', async () => {
    const pool = createTestPool();
    for (let i = 0; i < 3; i += 1) pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await settle();
    expect(requests(latest(RELAY_A))).toHaveLength(3);

    latest(RELAY_A).close();
    await advance(FIRST_RECONNECT_MS);
    latest(RELAY_A).open();
    await settle();
    await advance(120_000);

    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(FakeWebSocket.live()).toHaveLength(1);
    expect(requests(latest(RELAY_A))).toHaveLength(3);
  });

  it('leaves the other relays alone', async () => {
    const pool = createTestPool();
    pool.subscribeMany([RELAY_A, RELAY_B], FILTERS, {});
    latest(RELAY_A).open();
    latest(RELAY_B).open();
    await settle();

    latest(RELAY_A).close();
    await advance(FIRST_RECONNECT_MS);
    latest(RELAY_A).open();
    await settle();

    expect(FakeWebSocket.instances.filter((ws) => ws.url === RELAY_A)).toHaveLength(2);
    expect(requests(latest(RELAY_A))).toHaveLength(1);
    expect(FakeWebSocket.instances.filter((ws) => ws.url === RELAY_B)).toHaveLength(1);
    expect(requests(latest(RELAY_B))).toHaveLength(1);
  });

  it('does not reconnect for a subscription the caller closed', async () => {
    const pool = createTestPool();
    const sub = pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await settle();

    latest(RELAY_A).close();
    sub.close();
    await advance(120_000);

    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('does not repeat a request the relay refused', async () => {
    const pool = createTestPool();
    pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await settle();

    const [[, id]] = requests(latest(RELAY_A));
    latest(RELAY_A).receive(JSON.stringify(['CLOSED', id, 'auth-required: log in first']));
    await advance(120_000);
    await pool.ensureRelay(RELAY_A);
    await settle();

    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(requests(latest(RELAY_A))).toHaveLength(1);
  });

  it('subscribes once a relay that was down at first becomes reachable', async () => {
    const pool = createTestPool();
    pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).fail();
    await settle();

    for (let i = 0; i < 10 && FakeWebSocket.instances.length < 2; i += 1) {
      await advance(FIRST_RECONNECT_MS);
    }
    latest(RELAY_A).open();
    await settle();

    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(requests(latest(RELAY_A))).toHaveLength(1);
  });

  it('subscribes as soon as a handshake slower than the timeout finishes', async () => {
    const pool = createTestPool();
    const received: string[] = [];
    pool.subscribeMany([RELAY_A], FILTERS, { onevent: (event) => received.push(event.content) });

    // The reconnector has already tried again, in vain, by the time it opens.
    await advance(CONNECTION_TIMEOUT_MS + FIRST_RECONNECT_MS + 1_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    latest(RELAY_A).open();
    await settle();

    expect(requests(latest(RELAY_A)).map(([, , ...filters]) => filters)).toEqual([FILTERS]);
    sendToAll(latest(RELAY_A), noteEvent('1'));
    await settle();
    expect(received).toEqual(['1']);

    await advance(120_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(requests(latest(RELAY_A))).toHaveLength(1);
  });

  it('resumes at once when another caller reconnects the relay first', async () => {
    const pool = createTestPool();
    pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await settle();

    latest(RELAY_A).close();
    await settle();
    const reconnected = pool.ensureRelay(RELAY_A);
    latest(RELAY_A).open();
    await reconnected;
    await settle();
    expect(requests(latest(RELAY_A))).toHaveLength(1);

    await advance(120_000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(requests(latest(RELAY_A))).toHaveLength(1);
  });

  it('waits longer each time for a relay that keeps dropping the connection', async () => {
    const pool = createTestPool();
    pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await settle();

    for (const delay of [2_000, 4_000, 8_000, 16_000]) {
      const count = FakeWebSocket.instances.length;
      latest(RELAY_A).close();
      await advance(delay - 1);
      expect(FakeWebSocket.instances).toHaveLength(count);
      await advance(1);
      expect(FakeWebSocket.instances).toHaveLength(count + 1);
      latest(RELAY_A).open();
      await settle();
    }

    // After a long stable connection the wait is short again.
    const count = FakeWebSocket.instances.length;
    await advance(60_000);
    latest(RELAY_A).close();
    await advance(FIRST_RECONNECT_MS);
    expect(FakeWebSocket.instances).toHaveLength(count + 1);
  });

  it('never holds more than one socket for an unresponsive relay', async () => {
    const pool = createTestPool();
    for (let i = 0; i < 5; i += 1) pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await settle();
    latest(RELAY_A).close();

    let maxLive = 0;
    for (let elapsed = 0; elapsed < 600_000; elapsed += 1_000) {
      await vi.advanceTimersByTimeAsync(1_000);
      maxLive = Math.max(maxLive, FakeWebSocket.live().length);
    }

    expect(maxLive).toBe(1);
    // About one attempt per minute once the wait has reached its cap.
    expect(FakeWebSocket.instances.length).toBeLessThan(20);
  });

  it('retries without waiting when the browser comes back online', async () => {
    const onlineTarget = new EventTarget();
    const pool = createTestPool(onlineTarget);
    pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await settle();

    latest(RELAY_A).close();
    await settle();
    expect(FakeWebSocket.instances).toHaveLength(1);

    onlineTarget.dispatchEvent(new Event('online'));
    await advance(0);
    expect(FakeWebSocket.instances).toHaveLength(2);
    latest(RELAY_A).open();
    await settle();
    expect(requests(latest(RELAY_A))).toHaveLength(1);
  });

  it('reports EOSE once, counting relays that cannot be reached', async () => {
    const pool = createTestPool();
    const oneose = vi.fn();
    pool.subscribeMany([RELAY_A, RELAY_B], FILTERS, { oneose });
    latest(RELAY_A).open();
    await settle();
    sendEose(latest(RELAY_A));
    await settle();
    expect(oneose).not.toHaveBeenCalled();

    // RELAY_B times out.
    await advance(CONNECTION_TIMEOUT_MS);
    expect(oneose).toHaveBeenCalledTimes(1);

    latest(RELAY_A).close();
    await advance(FIRST_RECONNECT_MS);
    latest(RELAY_A).open();
    await settle();
    sendEose(latest(RELAY_A));
    await settle();
    expect(oneose).toHaveBeenCalledTimes(1);
  });

  it('accepts a relay list with duplicates and an invalid URL', async () => {
    const pool = createTestPool();
    const oneose = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    pool.subscribeMany([RELAY_A, 'a.example', 'wss://'], FILTERS, { oneose });
    latest(RELAY_A).open();
    await settle();
    sendEose(latest(RELAY_A));
    await settle();

    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(requests(latest(RELAY_A))).toHaveLength(1);
    expect(oneose).toHaveBeenCalledTimes(1);
  });

  it('tells the caller when a closed subscription has ended on every relay', async () => {
    const pool = createTestPool();
    const onclose = vi.fn();
    const sub = pool.subscribeMany([RELAY_A, RELAY_B], FILTERS, { onclose });
    latest(RELAY_A).open();
    latest(RELAY_B).open();
    await settle();

    // One relay is waiting to be reconnected, the other is still subscribed.
    latest(RELAY_A).close();
    await settle();
    expect(onclose).not.toHaveBeenCalled();

    sub.close();
    await settle();
    expect(onclose).toHaveBeenCalledTimes(1);
    expect(latest(RELAY_B).sent.at(-1)).toContain('"CLOSE"');
  });
});
