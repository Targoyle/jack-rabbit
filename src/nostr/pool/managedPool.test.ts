import { type Event as NostrEvent, type VerifiedEvent } from 'nostr-tools/pure';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CHECK_INTERVAL_MS,
  type ConnectionCheckResult,
  HIDDEN_CHECK_MS,
} from '@/nostr/pool/connectionChecker';
import { FakeWebSocket } from '@/nostr/pool/fakeWebSocket';
import { ManagedPool, type ManagedPoolOptions } from '@/nostr/pool/managedPool';
import { createManagedWebSocket } from '@/nostr/pool/managedWebSocket';
import { CLOCK_CHECK_MS, PageLifecycle } from '@/nostr/pool/pageLifecycle';
import { RelaySocketRegistry } from '@/nostr/pool/relaySocketRegistry';
import { UNUSED_RELAY_CLOSE_MS } from '@/nostr/pool/relayUsage';
import { PROBE_BUFFERED_EVENTS_MS, PROBE_TIMEOUT_MS } from '@/nostr/pool/socketProbe';

const RELAY_A = 'wss://a.example/';
const RELAY_B = 'wss://b.example/';
const FIRST_RECONNECT_MS = 2_000;
const CONNECTION_TIMEOUT_MS = 4_400;
const FILTERS = [{ kinds: [1], limit: 25 }];

const acceptAllEvents = (() => true) as unknown as (event: NostrEvent) => event is VerifiedEvent;

const createTestPool = (
  onlineTarget?: EventTarget,
  options?: Pick<ManagedPoolOptions, 'pageLifecycle' | 'onConnectionCheck'>,
) => {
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
    ...options,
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

describe('when the page comes back', () => {
  let documentTarget: EventTarget & { visibilityState: DocumentVisibilityState };
  let windowTarget: EventTarget;
  let results: ConnectionCheckResult[];

  const createCheckedPool = () =>
    createTestPool(windowTarget, {
      pageLifecycle: new PageLifecycle({ windowTarget, documentTarget }),
      onConnectionCheck: (result) => results.push(result),
    });

  const resume = () => documentTarget.dispatchEvent(new Event('resume'));

  const setVisibility = (state: DocumentVisibilityState) => {
    documentTarget.visibilityState = state;
    documentTarget.dispatchEvent(new Event('visibilitychange'));
  };

  const probes = (socket: FakeWebSocket) => requests(socket).filter(([, id]) => id === 'probe');

  const answer = (socket: FakeWebSocket) => socket.receive(JSON.stringify(['EOSE', 'probe']));

  /** The requests of the app, without the probes. */
  const subscriptions = (socket: FakeWebSocket) =>
    requests(socket).filter(([, id]) => id !== 'probe');

  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    documentTarget = Object.assign(new EventTarget(), {
      visibilityState: 'visible' as DocumentVisibilityState,
    });
    windowTarget = new EventTarget();
    results = [];
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('reconnects at once, whatever wait the previous failures had led to', async () => {
    const pool = createCheckedPool();
    pool.subscribeMany([RELAY_A], FILTERS, {});
    // Refused connections, until the wait after the last one is near its cap.
    const count = 7;
    for (let i = 0; i < 600 && FakeWebSocket.instances.length < count; i += 1) {
      latest(RELAY_A).fail();
      await advance(1_000);
    }
    latest(RELAY_A).fail();
    await advance(20_000);
    expect(FakeWebSocket.instances).toHaveLength(count);

    resume();
    await settle();

    expect(FakeWebSocket.instances).toHaveLength(count + 1);
    latest(RELAY_A).open();
    await settle();
    expect(subscriptions(latest(RELAY_A))).toHaveLength(1);
    expect(results).toEqual([{ closed: 1, probed: 0, unanswered: 0 }]);
  });

  it('retries soon when an attempt that was already under way fails', async () => {
    const pool = createCheckedPool();
    pool.subscribeMany([RELAY_A], FILTERS, {});
    const count = 7;
    for (let i = 0; i < 600 && FakeWebSocket.instances.length < count; i += 1) {
      latest(RELAY_A).fail();
      await advance(1_000);
    }
    expect(FakeWebSocket.live()).toHaveLength(1);

    resume();
    latest(RELAY_A).fail();
    // Without the check, the next attempt would come about a minute later.
    await advance(10_000);

    expect(FakeWebSocket.instances).toHaveLength(count + 1);
    expect(results).toEqual([{ closed: 0, probed: 0, unanswered: 0 }]);
  });

  it('keeps a socket that answers, and asks only once', async () => {
    const pool = createCheckedPool();
    pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await settle();

    resume();
    expect(probes(latest(RELAY_A))).toHaveLength(1);
    answer(latest(RELAY_A));
    await advance(120_000);

    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(latest(RELAY_A).closed).toBe(false);
    expect(probes(latest(RELAY_A))).toHaveLength(1);
    expect(latest(RELAY_A).sent.at(-1)).toBe('["CLOSE","probe"]');
    expect(results).toEqual([{ closed: 0, probed: 1, unanswered: 0 }]);
  });

  it('replaces a socket that looks open but is dead', async () => {
    const pool = createCheckedPool();
    const received: string[] = [];
    pool.subscribeMany([RELAY_A, RELAY_B], FILTERS, {
      onevent: (event) => received.push(event.content),
    });
    latest(RELAY_A).open();
    latest(RELAY_B).open();
    await settle();
    const dead = latest(RELAY_A);
    sendToAll(dead, noteEvent('1'));
    await settle();

    resume();
    answer(latest(RELAY_B));
    await advance(PROBE_TIMEOUT_MS - 1);
    expect(dead.closed).toBe(false);
    await advance(1);

    // Closed and replaced without the usual wait. The other relay is left alone.
    expect(dead.closed).toBe(true);
    expect(FakeWebSocket.live().map((socket) => socket.url)).toEqual([RELAY_B, RELAY_A]);
    expect(FakeWebSocket.instances).toHaveLength(3);
    latest(RELAY_A).open();
    await settle();
    expect(subscriptions(latest(RELAY_A)).map(([, , ...filters]) => filters)).toEqual([FILTERS]);
    sendToAll(latest(RELAY_A), noteEvent('1'));
    sendToAll(latest(RELAY_A), noteEvent('2'));
    await settle();
    expect(received).toEqual(['1', '2']);
    expect(results).toEqual([{ closed: 0, probed: 2, unanswered: 1 }]);
  });

  it('does not wait for the close event of a dead socket', async () => {
    const pool = createCheckedPool();
    pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await settle();
    const dead = latest(RELAY_A);
    const reportClose = dead.onclose;
    // The browser waits for the closing handshake, which never comes.
    dead.close = () => {
      dead.closed = true;
    };

    resume();
    await advance(PROBE_TIMEOUT_MS);
    expect(FakeWebSocket.instances).toHaveLength(2);
    latest(RELAY_A).open();
    await settle();

    reportClose?.(new Event('close'));
    await advance(CLOCK_CHECK_MS);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(subscriptions(latest(RELAY_A))).toHaveLength(1);
  });

  it('reconnects at once when the sockets close right after a resume', async () => {
    // What Edge does to a frozen tab: every close event comes after `resume`.
    const pool = createCheckedPool();
    pool.subscribeMany([RELAY_A, RELAY_B], FILTERS, {});
    latest(RELAY_A).open();
    latest(RELAY_B).open();
    await settle();

    resume();
    FakeWebSocket.live().forEach((socket) => {
      socket.close();
    });
    await settle();

    expect(FakeWebSocket.instances).toHaveLength(4);
    expect(FakeWebSocket.live()).toHaveLength(2);
    expect(results).toEqual([{ closed: 2, probed: 2, unanswered: 0 }]);
  });

  it('closes a dead socket that nobody waits for, and leaves the relay disconnected', async () => {
    const pool = createCheckedPool();
    const connecting = pool.ensureRelay(RELAY_A);
    latest(RELAY_A).open();
    await connecting;

    resume();
    await advance(PROBE_TIMEOUT_MS + 60_000);

    expect(latest(RELAY_A).closed).toBe(true);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(pool.listConnectionStatus().get(RELAY_A)).toBe(false);
  });

  it.each([
    ['a refusal', JSON.stringify(['CLOSED', 'probe', 'auth-required: log in first'])],
    ['a notice', JSON.stringify(['NOTICE', 'too many subscriptions'])],
  ])('takes %s for an answer', async (_name, message) => {
    const pool = createCheckedPool();
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await settle();

    resume();
    latest(RELAY_A).receive(message);
    await advance(PROBE_TIMEOUT_MS);

    expect(latest(RELAY_A).closed).toBe(false);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('does not take events that were buffered while the page stopped for an answer', async () => {
    const pool = createCheckedPool();
    pool.subscribeMany([RELAY_A, RELAY_B], FILTERS, {});
    latest(RELAY_A).open();
    latest(RELAY_B).open();
    await settle();
    const [socketA, socketB] = [latest(RELAY_A), latest(RELAY_B)];

    resume();
    sendToAll(socketA, noteEvent('1'));
    sendToAll(socketB, noteEvent('1'));
    await advance(PROBE_BUFFERED_EVENTS_MS);
    // This one arrived after the page had come back.
    sendToAll(socketB, noteEvent('2'));
    await advance(PROBE_TIMEOUT_MS);

    expect(socketA.closed).toBe(true);
    expect(socketB.closed).toBe(false);
  });

  it('checks after a long absence of the user, not after a short one', async () => {
    const pool = createCheckedPool();
    pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await settle();

    setVisibility('hidden');
    await advance(HIDDEN_CHECK_MS - 1);
    setVisibility('visible');
    expect(probes(latest(RELAY_A))).toHaveLength(0);

    setVisibility('hidden');
    await advance(HIDDEN_CHECK_MS);
    expect(probes(latest(RELAY_A))).toHaveLength(0);
    setVisibility('visible');
    expect(probes(latest(RELAY_A))).toHaveLength(1);
  });

  it('checks after the PC slept, which only the clock tells', async () => {
    const pool = createCheckedPool();
    pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await advance(CLOCK_CHECK_MS);

    vi.setSystemTime(Date.now() + 3_600_000);
    expect(probes(latest(RELAY_A))).toHaveLength(0);
    await advance(CLOCK_CHECK_MS);

    expect(probes(latest(RELAY_A))).toHaveLength(1);
  });

  it('checks a page restored from the back/forward cache, not one just loaded', async () => {
    const pool = createCheckedPool();
    pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await settle();

    windowTarget.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }));
    expect(probes(latest(RELAY_A))).toHaveLength(0);
    windowTarget.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    expect(probes(latest(RELAY_A))).toHaveLength(1);
  });

  it('waits for the network before it checks', async () => {
    const pool = createCheckedPool();
    pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await settle();

    vi.stubGlobal('navigator', { onLine: false });
    resume();
    await advance(PROBE_TIMEOUT_MS);
    expect(probes(latest(RELAY_A))).toHaveLength(0);
    expect(latest(RELAY_A).closed).toBe(false);

    vi.stubGlobal('navigator', { onLine: true });
    windowTarget.dispatchEvent(new Event('online'));
    expect(probes(latest(RELAY_A))).toHaveLength(1);
  });

  it('checks once however often the page comes and goes', async () => {
    const pool = createCheckedPool();
    pool.subscribeMany([RELAY_A, RELAY_B], FILTERS, {});
    // RELAY_B never answers the handshake.
    latest(RELAY_A).open();
    await settle();

    let maxLive = 0;
    const duration = CHECK_INTERVAL_MS * 3;
    for (let elapsed = 0; elapsed < duration; elapsed += 500) {
      resume();
      setVisibility('hidden');
      setVisibility('visible');
      answer(latest(RELAY_A));
      await advance(500);
      maxLive = Math.max(maxLive, FakeWebSocket.live().length);
    }

    expect(probes(latest(RELAY_A))).toHaveLength(3);
    expect(results).toHaveLength(3);
    expect(maxLive).toBe(2);
    // No more than one attempt per check on the hanging relay, after the first.
    const attempts = FakeWebSocket.instances.filter((socket) => socket.url === RELAY_B);
    expect(attempts.length).toBeLessThanOrEqual(4);
  });

  it('gives a probe a new deadline when the page stops and comes back meanwhile', async () => {
    const pool = createCheckedPool();
    pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await settle();

    resume();
    await advance(PROBE_TIMEOUT_MS - 1);
    // Frozen here: the clock moves on, the timers do not.
    vi.setSystemTime(Date.now() + CHECK_INTERVAL_MS);
    resume();
    await advance(PROBE_TIMEOUT_MS - 1);
    answer(latest(RELAY_A));
    await settle();

    expect(FakeWebSocket.instances).toHaveLength(1);
    // Both checks end with the same answer.
    expect(results).toEqual([
      { closed: 0, probed: 1, unanswered: 0 },
      { closed: 0, probed: 1, unanswered: 0 },
    ]);
  });
});

describe('relays that are not to be kept', () => {
  const sockets = (url: string) => FakeWebSocket.instances.filter((ws) => ws.url === url);

  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('disconnects a relay removed from the settings, and only that one', async () => {
    const pool = createTestPool();
    pool.keepRelays([RELAY_A, RELAY_B]);
    const before = pool.subscribeMany([RELAY_A, RELAY_B], FILTERS, {});
    latest(RELAY_A).open();
    latest(RELAY_B).open();
    await settle();

    // The columns subscribe again without the removed relay.
    pool.keepRelays([RELAY_B]);
    before.close();
    pool.subscribeMany([RELAY_B], FILTERS, {});
    await advance(UNUSED_RELAY_CLOSE_MS - 1);
    expect(latest(RELAY_A).closed).toBe(false);
    await advance(1);

    expect(latest(RELAY_A).closed).toBe(true);
    expect([...pool.listConnectionStatus()]).toEqual([[RELAY_B, true]]);
    await advance(600_000);
    expect(sockets(RELAY_A)).toHaveLength(1);
    expect(sockets(RELAY_B)).toHaveLength(1);
    expect(latest(RELAY_B).closed).toBe(false);
  });

  it('keeps an unused relay that is still in the settings', async () => {
    const pool = createTestPool();
    pool.keepRelays(['a.example']);
    const connecting = pool.ensureRelay(RELAY_A);
    latest(RELAY_A).open();
    await connecting;

    await advance(600_000);

    expect(latest(RELAY_A).closed).toBe(false);
  });

  it('keeps a relay that another subscription uses, until that one ends', async () => {
    const pool = createTestPool();
    pool.keepRelays([RELAY_A]);
    const home = pool.subscribeMany([RELAY_A], FILTERS, {});
    // A column with its own list of relays.
    const received: string[] = [];
    const column = pool.subscribeMany([RELAY_A], FILTERS, {
      onevent: (event) => received.push(event.content),
    });
    latest(RELAY_A).open();
    await settle();

    pool.keepRelays([]);
    home.close();
    await advance(600_000);
    expect(latest(RELAY_A).closed).toBe(false);

    // It is also still reconnected, and not given up while it waits for that.
    latest(RELAY_A).close();
    await advance(FIRST_RECONNECT_MS);
    latest(RELAY_A).open();
    await advance(600_000);
    expect(sockets(RELAY_A)).toHaveLength(2);
    sendToAll(latest(RELAY_A), noteEvent('1'));
    await settle();
    expect(received).toEqual(['1']);

    column.close();
    await advance(UNUSED_RELAY_CLOSE_MS);
    expect(latest(RELAY_A).closed).toBe(true);
    await advance(600_000);
    expect(sockets(RELAY_A)).toHaveLength(2);
  });

  it.each([
    ['finishes', 3_000],
    ['finishes after its attempt timed out', CONNECTION_TIMEOUT_MS + 3_000],
    ['never finishes', undefined],
  ])('ends a connection whose handshake %s after the removal', async (_name, openAfterMs) => {
    const pool = createTestPool();
    pool.keepRelays([RELAY_A]);
    const sub = pool.subscribeMany([RELAY_A], FILTERS, {});
    await advance(1_000);

    pool.keepRelays([]);
    sub.close();
    if (openAfterMs != null) {
      await advance(openAfterMs - 1_000);
      latest(RELAY_A).open();
    }
    await advance(600_000);

    expect(sockets(RELAY_A)).toHaveLength(1);
    expect(latest(RELAY_A).closed).toBe(true);
    expect([...pool.listConnectionStatus()]).toEqual([]);
  });

  it('gives up a relay removed while it waits for the next attempt', async () => {
    const pool = createTestPool();
    pool.keepRelays([RELAY_A]);
    const sub = pool.subscribeMany([RELAY_A], FILTERS, {});
    for (let i = 0; i < 600 && sockets(RELAY_A).length < 4; i += 1) {
      latest(RELAY_A).fail();
      await advance(1_000);
    }
    latest(RELAY_A).fail();
    await settle();

    pool.keepRelays([]);
    sub.close();
    await advance(600_000);

    expect(sockets(RELAY_A)).toHaveLength(4);
    expect([...pool.listConnectionStatus()]).toEqual([]);
  });

  it('uses the same socket if the relay is added back at once', async () => {
    const pool = createTestPool();
    pool.keepRelays([RELAY_A]);
    const before = pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await settle();

    pool.keepRelays([]);
    before.close();
    await advance(UNUSED_RELAY_CLOSE_MS - 1);
    pool.keepRelays([RELAY_A]);
    pool.subscribeMany([RELAY_A], FILTERS, {});
    await advance(600_000);

    expect(sockets(RELAY_A)).toHaveLength(1);
    expect(latest(RELAY_A).closed).toBe(false);
  });

  it('connects to a relay that is added back later', async () => {
    const pool = createTestPool();
    pool.keepRelays([RELAY_A]);
    const before = pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await settle();
    pool.keepRelays([]);
    before.close();
    await advance(60_000);

    pool.keepRelays([RELAY_A]);
    const received: string[] = [];
    pool.subscribeMany([RELAY_A], FILTERS, { onevent: (event) => received.push(event.content) });
    expect(sockets(RELAY_A)).toHaveLength(2);
    latest(RELAY_A).open();
    await settle();
    sendToAll(latest(RELAY_A), noteEvent('1'));
    await advance(600_000);

    expect(received).toEqual(['1']);
    expect(latest(RELAY_A).closed).toBe(false);
    // And it is reconnected like any other.
    latest(RELAY_A).close();
    await advance(FIRST_RECONNECT_MS);
    expect(sockets(RELAY_A)).toHaveLength(3);
  });

  it('starts over with a relay that is added back during a long wait', async () => {
    const pool = createTestPool();
    pool.keepRelays([RELAY_A]);
    const before = pool.subscribeMany([RELAY_A], FILTERS, {});
    // Refused connections, until the wait after the last one is near its cap.
    const count = 7;
    for (let i = 0; i < 600 && sockets(RELAY_A).length < count; i += 1) {
      latest(RELAY_A).fail();
      await advance(1_000);
    }
    latest(RELAY_A).fail();
    pool.keepRelays([]);
    before.close();
    await advance(UNUSED_RELAY_CLOSE_MS);
    expect(sockets(RELAY_A)).toHaveLength(count);

    pool.keepRelays([RELAY_A]);
    pool.subscribeMany([RELAY_A], FILTERS, {});
    expect(sockets(RELAY_A)).toHaveLength(count + 1);
    // The next waits are short again, too.
    latest(RELAY_A).fail();
    await advance(10_000);
    expect(sockets(RELAY_A)).toHaveLength(count + 2);
  });

  it('lets a publish finish that was under way', async () => {
    const pool = createTestPool();
    pool.keepRelays([RELAY_A]);
    const connecting = pool.ensureRelay(RELAY_A);
    pool.keepRelays([]);
    await advance(4_000);
    latest(RELAY_A).open();
    const relay = await connecting;
    const event = noteEvent('1');
    const publishing = relay.publish(event);

    // Just before nostr-tools would give up.
    await advance(relay.publishTimeout - 100);
    latest(RELAY_A).receive(JSON.stringify(['OK', event.id, true, 'saved']));
    await expect(publishing).resolves.toBe('saved');

    await advance(UNUSED_RELAY_CLOSE_MS);
    expect(latest(RELAY_A).closed).toBe(true);
  });

  it('neither probes nor reconnects a disconnected relay when the page comes back', async () => {
    const documentTarget = Object.assign(new EventTarget(), {
      visibilityState: 'visible' as DocumentVisibilityState,
    });
    const windowTarget = new EventTarget();
    const results: ConnectionCheckResult[] = [];
    const pool = createTestPool(windowTarget, {
      pageLifecycle: new PageLifecycle({ windowTarget, documentTarget }),
      onConnectionCheck: (result) => results.push(result),
    });
    pool.keepRelays([RELAY_A]);
    const sub = pool.subscribeMany([RELAY_A], FILTERS, {});
    latest(RELAY_A).open();
    await settle();
    pool.keepRelays([]);
    sub.close();

    // Unused, but still open: the check may look at it, and must not bring it back.
    documentTarget.dispatchEvent(new Event('resume'));
    await advance(UNUSED_RELAY_CLOSE_MS);
    expect(latest(RELAY_A).closed).toBe(true);
    const sent = latest(RELAY_A).sent.length;

    await advance(CHECK_INTERVAL_MS);
    documentTarget.dispatchEvent(new Event('resume'));
    await advance(600_000);

    expect(latest(RELAY_A).sent).toHaveLength(sent);
    expect(sockets(RELAY_A)).toHaveLength(1);
    expect(results.at(-1)).toEqual({ closed: 0, probed: 0, unanswered: 0 });
  });
});
