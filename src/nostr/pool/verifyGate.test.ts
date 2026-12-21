import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeVerifyWorker } from '@/nostr/pool/fakeVerifyWorker';
import { VerifyGate, type VerifyGateOptions } from '@/nostr/pool/verifyGate';
import { VerifyWorkerClient } from '@/nostr/pool/verifyWorkerClient';

const message = (data: string): MessageEvent => ({ data }) as MessageEvent;
const eventMessage = (id: string): string => `["EVENT","sub:1",{"id":"${id}"}]`;

const createGate = (
  options: Partial<VerifyGateOptions> = {},
  clientOptions: { batchSize?: number } = {},
) => {
  const delivered: string[] = [];
  const remembered: string[] = [];
  const client = new VerifyWorkerClient({
    createWorker: () => new FakeVerifyWorker(),
    workerCount: 1,
    batchSize: clientOptions.batchSize ?? 2,
    flushDelayMs: 1,
  });
  const gate = new VerifyGate((event) => delivered.push(event.data as string), {
    client,
    verifySynchronously: (raw) => raw.includes('"good"'),
    rememberVerified: (key) => remembered.push(key),
    ...options,
  });
  return { gate, client, delivered, remembered };
};

const startWorker = (verdictFor?: FakeVerifyWorker['verdictFor']) => {
  const worker = FakeVerifyWorker.instances[0];
  if (verdictFor != null) worker.verdictFor = verdictFor;
  worker.ready();
  return worker;
};

describe('verify gate', () => {
  beforeEach(() => {
    FakeVerifyWorker.instances = [];
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('delivers verified events and drops invalid ones, in order', async () => {
    const { gate, delivered, remembered } = createGate();
    gate.handleMessage(message(eventMessage('good')));
    gate.handleMessage(message(eventMessage('bad')));
    gate.handleMessage(message('["EOSE","sub:1"]'));
    const worker = startWorker((raw) =>
      raw.includes('"good"') ? { valid: true, key: 'k'.repeat(10) } : { valid: false },
    );
    expect(worker.requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5);
    expect(delivered).toEqual([eventMessage('good'), '["EOSE","sub:1"]']);
    expect(remembered).toEqual(['k'.repeat(10)]);
  });

  it('keeps arrival order when verdicts come back out of order', async () => {
    const { gate, delivered } = createGate({}, { batchSize: 1 });
    gate.handleMessage(message(eventMessage('first')));
    gate.handleMessage(message(eventMessage('second')));
    gate.handleMessage(message('["NOTICE","hi"]'));
    const worker = FakeVerifyWorker.instances[0];
    worker.holdAnswers = true;
    worker.ready();
    await vi.advanceTimersByTimeAsync(5);
    // Answer the second batch first; nothing may pass the first event.
    const [firstBatch, secondBatch] = worker.requests;
    worker.answer(secondBatch);
    expect(delivered).toEqual([]);
    worker.answer(firstBatch);
    expect(delivered).toEqual([eventMessage('first'), eventMessage('second'), '["NOTICE","hi"]']);
  });

  it('passes non-EVENT messages without sending them to a worker', async () => {
    const { gate, delivered } = createGate();
    gate.handleMessage(message('["EOSE","sub:1"]'));
    gate.handleMessage(message('["OK","abc",true,""]'));
    gate.handleMessage(message('["NOTICE","hello"]'));
    expect(delivered).toHaveLength(3);
    expect(FakeVerifyWorker.instances).toHaveLength(0);
  });

  it('delivers messages that do not look like EVENT for synchronous checking', () => {
    const { gate, delivered } = createGate();
    // Whitespace variants are not held; nostr-tools verifies them itself.
    gate.handleMessage(message('[ "EVENT" , "sub:1" , {} ]'));
    expect(delivered).toEqual(['[ "EVENT" , "sub:1" , {} ]']);
    expect(FakeVerifyWorker.instances).toHaveLength(0);
  });

  it('verifies synchronously when the worker outcome is fallback', async () => {
    const { gate, delivered } = createGate();
    gate.handleMessage(message(eventMessage('good')));
    gate.handleMessage(message(eventMessage('bad')));
    FakeVerifyWorker.instances[0].initError();
    await vi.advanceTimersByTimeAsync(5);
    expect(delivered).toEqual([eventMessage('good')]);
  });

  it('delivers as-is once workers are unavailable, for synchronous checking', async () => {
    const { gate, client, delivered } = createGate();
    gate.handleMessage(message(eventMessage('good')));
    FakeVerifyWorker.instances[0].initError();
    await vi.advanceTimersByTimeAsync(5);
    expect(client.state).toBe('unavailable');
    gate.handleMessage(message(eventMessage('bad')));
    // Delivered unverified by the gate; the pool's verifyEvent rejects it.
    expect(delivered).toEqual([eventMessage('good'), eventMessage('bad')]);
  });

  it('verifies synchronously instead of queueing without bound', async () => {
    const { gate, delivered } = createGate({ maxQueuedMessages: 2 });
    const worker = () => FakeVerifyWorker.instances[0];
    gate.handleMessage(message(eventMessage('good')));
    worker().holdAnswers = true;
    worker().verdictFor = (raw) => ({ valid: raw.includes('"good"') });
    worker().ready();
    gate.handleMessage(message(eventMessage('bad')));
    gate.handleMessage(message(eventMessage('good')));
    // The third message pushed the queue past its cap, so the oldest was
    // checked synchronously and delivered; the rest still wait.
    expect(delivered).toEqual([eventMessage('good')]);
    worker().requests.forEach((request) => worker().answer(request));
    await vi.advanceTimersByTimeAsync(5);
    expect(delivered).toEqual([eventMessage('good'), eventMessage('good')]);
  });

  it('discards pending messages on close and delivers the ready head', async () => {
    const { gate, delivered } = createGate();
    gate.handleMessage(message('["NOTICE","before"]'));
    gate.handleMessage(message(eventMessage('good')));
    gate.handleMessage(message('["EOSE","sub:1"]'));
    const worker = FakeVerifyWorker.instances[0];
    worker.holdAnswers = true;
    worker.ready();
    gate.close();
    expect(delivered).toEqual(['["NOTICE","before"]']);
    // A late verdict delivers nothing.
    worker.requests.forEach((request) => worker.answer(request));
    await vi.advanceTimersByTimeAsync(5);
    expect(delivered).toEqual(['["NOTICE","before"]']);
    gate.handleMessage(message(eventMessage('good')));
    expect(delivered).toEqual(['["NOTICE","before"]']);
  });

  it('delivers duplicates from other relays as they arrive', async () => {
    const { gate, delivered } = createGate();
    gate.handleMessage(message(eventMessage('good')));
    gate.handleMessage(message(eventMessage('good')));
    startWorker();
    await vi.advanceTimersByTimeAsync(5);
    expect(delivered).toEqual([eventMessage('good'), eventMessage('good')]);
  });
});
