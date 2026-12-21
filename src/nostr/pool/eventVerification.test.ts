import {
  finalizeEvent,
  generateSecretKey,
  verifyEvent as verifyEventPure,
  type Event as NostrEvent,
} from 'nostr-tools/pure';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { EventVerification } from '@/nostr/pool/eventVerification';
import { EventVerifier } from '@/nostr/pool/eventVerifier';
import { FakeVerifyWorker } from '@/nostr/pool/fakeVerifyWorker';
import { FakeWebSocket } from '@/nostr/pool/fakeWebSocket';
import { ManagedPool } from '@/nostr/pool/managedPool';
import { createManagedWebSocket } from '@/nostr/pool/managedWebSocket';
import { RelaySocketRegistry } from '@/nostr/pool/relaySocketRegistry';
import { VerifyWorkerClient } from '@/nostr/pool/verifyWorkerClient';

const RELAY_URL = 'wss://relay.example/';
const secretKey = generateSecretKey();

const signed = (content: string): NostrEvent => {
  const event = finalizeEvent({ kind: 1, created_at: 1_700_000_000, tags: [], content }, secretKey);
  return JSON.parse(JSON.stringify(event)) as NostrEvent;
};

const settle = async () => {
  for (let i = 0; i < 10; i += 1) {
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
  }
};

/** A worker that runs the real verification logic, just in this process. */
const realVerdictWorker = () => {
  const verifier = new EventVerifier((event) => {
    if (!verifyEventPure(event)) throw new Error('signature is invalid');
  });
  const worker = new FakeVerifyWorker();
  worker.verdictFor = (raw) => verifier.verifyRawMessage(raw);
  queueMicrotask(() => worker.ready());
  return worker;
};

const createTestPool = (verification: EventVerification) => {
  const registry = new RelaySocketRegistry();
  const ManagedWebSocket = createManagedWebSocket({
    registry,
    webSocketImplementation: FakeWebSocket as unknown as typeof WebSocket,
    createMessageGate: (deliver) => verification.createGate(deliver),
  });
  return new ManagedPool({
    verifyEvent: verification.verifyEvent,
    websocketImplementation: ManagedWebSocket as unknown as typeof WebSocket,
    registry,
  });
};

const subscribe = async (
  pool: ManagedPool,
  { maxWait, openAfterMs = 0 }: { maxWait?: number; openAfterMs?: number } = {},
) => {
  const received: string[] = [];
  const order: string[] = [];
  pool.subscribeMany([RELAY_URL], [{ kinds: [1] }], {
    onevent: (event) => {
      received.push(event.content);
      order.push(`event:${event.content}`);
    },
    oneose: () => order.push('eose'),
    maxWait,
  });
  const socket = FakeWebSocket.instances[0];
  if (openAfterMs > 0) {
    await new Promise((resolve) => {
      setTimeout(resolve, openAfterMs);
    });
  }
  socket.open();
  await settle();
  const requests = socket.sent
    .map((message) => JSON.parse(message) as [string, string])
    .filter(([type]) => type === 'REQ');
  const send = (event: NostrEvent) => {
    requests.forEach(([, id]) => socket.receive(JSON.stringify(['EVENT', id, event])));
  };
  const sendEose = () => {
    requests.forEach(([, id]) => socket.receive(JSON.stringify(['EOSE', id])));
  };
  return { socket, received, order, send, sendEose };
};

describe('event verification through the pool', () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    FakeVerifyWorker.instances = [];
  });

  it('delivers valid events, drops invalid ones, and keeps EOSE last', async () => {
    const verification = new EventVerification({
      workerClient: new VerifyWorkerClient({
        createWorker: realVerdictWorker,
        workerCount: 1,
        flushDelayMs: 1,
      }),
    });
    const pool = createTestPool(verification);
    const { received, order, send, sendEose } = await subscribe(pool);

    const valid = signed('valid');
    send(valid);
    send({ ...signed('bad sig'), sig: '0'.repeat(128) });
    send({ ...valid, content: 'swapped' });
    send(signed('also valid'));
    sendEose();
    await settle();

    expect(received).toEqual(['valid', 'also valid']);
    expect(order).toEqual(['event:valid', 'event:also valid', 'eose']);
    verification.dispose();
  });

  it('checks events from a socket that opened after the connection timeout', async () => {
    const verification = new EventVerification({
      workerClient: new VerifyWorkerClient({
        createWorker: realVerdictWorker,
        workerCount: 1,
        flushDelayMs: 1,
      }),
    });
    const pool = createTestPool(verification);
    // The connection times out after 80% of maxWait.
    const { received, send } = await subscribe(pool, { maxWait: 50, openAfterMs: 100 });

    send({ ...signed('bad sig'), sig: '0'.repeat(128) });
    send(signed('valid'));
    await settle();

    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(received).toEqual(['valid']);
    verification.dispose();
  });

  it('accepts the valid copy after an invalid copy with the same id', async () => {
    const verification = new EventVerification({
      workerClient: new VerifyWorkerClient({
        createWorker: realVerdictWorker,
        workerCount: 1,
        flushDelayMs: 1,
      }),
    });
    const pool = createTestPool(verification);
    const { received, send } = await subscribe(pool);

    const valid = signed('genuine');
    send({ ...valid, sig: '0'.repeat(128) });
    await settle();
    send(valid);
    await settle();
    expect(received).toEqual(['genuine']);
    verification.dispose();
  });

  it('answers the synchronous check from the cache after worker verification', async () => {
    const mainThreadVerify = vi.fn((event: NostrEvent) => {
      if (!verifyEventPure(event)) throw new Error('signature is invalid');
    });
    const verification = new EventVerification({
      mainThreadVerifier: () => mainThreadVerify,
      workerClient: new VerifyWorkerClient({
        createWorker: realVerdictWorker,
        workerCount: 1,
        flushDelayMs: 1,
      }),
    });
    const pool = createTestPool(verification);
    const { received, send } = await subscribe(pool);

    const valid = signed('cached');
    send(valid);
    await settle();
    expect(received).toEqual(['cached']);
    // nostr-tools called verifyEvent when the message was delivered, and
    // the cache answered without a main-thread signature check.
    expect(mainThreadVerify).not.toHaveBeenCalled();
    expect(verification.verifyEvent({ ...valid })).toBe(true);
    expect(mainThreadVerify).not.toHaveBeenCalled();
    // Content swapped under the same id is not answered from the cache.
    expect(verification.verifyEvent({ ...valid, content: 'swapped' })).toBe(false);
    verification.dispose();
  });

  it('verifies synchronously when no worker can start', async () => {
    const verification = new EventVerification({
      workerClient: new VerifyWorkerClient({
        createWorker: () => {
          throw new Error('workers unavailable');
        },
      }),
    });
    const pool = createTestPool(verification);
    const { received, send, sendEose } = await subscribe(pool);

    send(signed('sync valid'));
    send({ ...signed('sync bad'), sig: '0'.repeat(128) });
    sendEose();
    await settle();
    expect(received).toEqual(['sync valid']);
    verification.dispose();
  });

  it('verifies synchronously when the worker fails to initialize', async () => {
    const verification = new EventVerification({
      workerClient: new VerifyWorkerClient({
        createWorker: () => {
          const worker = new FakeVerifyWorker();
          queueMicrotask(() => worker.initError());
          return worker;
        },
        workerCount: 1,
        flushDelayMs: 1,
      }),
    });
    const pool = createTestPool(verification);
    const { received, send } = await subscribe(pool);

    send(signed('fallback valid'));
    send({ ...signed('fallback bad'), sig: '0'.repeat(128) });
    await settle();
    expect(received).toEqual(['fallback valid']);
    verification.dispose();
  });
});
