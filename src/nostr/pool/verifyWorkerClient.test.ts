import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeVerifyWorker } from '@/nostr/pool/fakeVerifyWorker';
import { VerifyWorkerClient, type VerifyOutcome } from '@/nostr/pool/verifyWorkerClient';

const createClient = (options: ConstructorParameters<typeof VerifyWorkerClient>[0] = {}) =>
  new VerifyWorkerClient({ createWorker: () => new FakeVerifyWorker(), ...options });

const collect = () => {
  const outcomes: VerifyOutcome[] = [];
  return { outcomes, onOutcome: (outcome: VerifyOutcome) => outcomes.push(outcome) };
};

describe('verify worker client', () => {
  beforeEach(() => {
    FakeVerifyWorker.instances = [];
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('spawns workers on first use and batches messages', async () => {
    const client = createClient({ workerCount: 1, batchSize: 4, flushDelayMs: 2 });
    expect(FakeVerifyWorker.instances).toHaveLength(0);
    const { outcomes, onOutcome } = collect();
    for (let i = 0; i < 3; i += 1) client.submit(`raw-${i}`, onOutcome);
    expect(FakeVerifyWorker.instances).toHaveLength(1);
    const worker = FakeVerifyWorker.instances[0];
    // Nothing is sent before the worker is ready.
    await vi.advanceTimersByTimeAsync(10);
    expect(worker.requests).toHaveLength(0);
    worker.ready();
    expect(worker.requests).toHaveLength(1);
    expect(worker.requests[0].raws).toEqual(['raw-0', 'raw-1', 'raw-2']);
    await vi.advanceTimersByTimeAsync(0);
    expect(outcomes).toEqual([
      { status: 'verified', valid: true },
      { status: 'verified', valid: true },
      { status: 'verified', valid: true },
    ]);
    client.dispose();
  });

  it('flushes a full batch without waiting for the delay', () => {
    const client = createClient({ workerCount: 1, batchSize: 2, flushDelayMs: 60_000 });
    const { onOutcome } = collect();
    client.submit('a', onOutcome);
    FakeVerifyWorker.instances[0].ready();
    client.submit('b', onOutcome);
    client.submit('c', onOutcome);
    const worker = FakeVerifyWorker.instances[0];
    expect(worker.requests.map((request) => request.raws)).toEqual([['a'], ['b', 'c']]);
    client.dispose();
  });

  it('spreads batches over the workers', async () => {
    const client = createClient({ workerCount: 2, batchSize: 2, flushDelayMs: 1 });
    const { outcomes, onOutcome } = collect();
    for (let i = 0; i < 8; i += 1) client.submit(`raw-${i}`, onOutcome);
    FakeVerifyWorker.instances.forEach((worker) => worker.ready());
    await vi.advanceTimersByTimeAsync(10);
    expect(outcomes).toHaveLength(8);
    FakeVerifyWorker.instances.forEach((worker) => {
      expect(worker.requests.length).toBeGreaterThan(0);
    });
    client.dispose();
  });

  it('falls back when workers cannot be created', () => {
    const client = new VerifyWorkerClient({
      createWorker: () => {
        throw new Error('no workers here');
      },
    });
    const { outcomes, onOutcome } = collect();
    client.submit('raw', onOutcome);
    expect(client.state).toBe('unavailable');
    expect(outcomes).toEqual([{ status: 'fallback' }]);
  });

  it('falls back when initialization fails or times out', async () => {
    const failed = createClient({ workerCount: 1 });
    const first = collect();
    failed.submit('raw', first.onOutcome);
    FakeVerifyWorker.instances[0].initError();
    expect(failed.state).toBe('unavailable');
    expect(first.outcomes).toEqual([{ status: 'fallback' }]);

    FakeVerifyWorker.instances = [];
    const slow = createClient({ workerCount: 1, initTimeoutMs: 1000 });
    const second = collect();
    slow.submit('raw', second.onOutcome);
    await vi.advanceTimersByTimeAsync(1000);
    expect(slow.state).toBe('unavailable');
    expect(second.outcomes).toEqual([{ status: 'fallback' }]);
    expect(FakeVerifyWorker.instances[0].terminated).toBe(true);
  });

  it('falls back when a worker does not answer in time', async () => {
    const client = createClient({ workerCount: 1, batchTimeoutMs: 500 });
    const { outcomes, onOutcome } = collect();
    client.submit('raw', onOutcome);
    const worker = FakeVerifyWorker.instances[0];
    worker.holdAnswers = true;
    worker.ready();
    await vi.advanceTimersByTimeAsync(2);
    expect(worker.requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(500);
    expect(outcomes).toEqual([{ status: 'fallback' }]);
    expect(client.state).toBe('unavailable');
    expect(worker.terminated).toBe(true);
  });

  it('retries on a surviving worker when one fails', async () => {
    const client = createClient({ workerCount: 2, batchSize: 1, flushDelayMs: 1 });
    const { outcomes, onOutcome } = collect();
    client.submit('raw', onOutcome);
    const [first, second] = FakeVerifyWorker.instances;
    first.holdAnswers = true;
    first.ready();
    second.ready();
    await vi.advanceTimersByTimeAsync(5);
    expect(first.requests).toHaveLength(1);
    first.fail();
    await vi.advanceTimersByTimeAsync(5);
    expect(second.requests).toHaveLength(1);
    expect(outcomes).toEqual([{ status: 'verified', valid: true }]);
    expect(client.state).toBe('ready');
    client.dispose();
  });

  it('falls back on a malformed answer instead of trusting it', async () => {
    const client = createClient({ workerCount: 1, flushDelayMs: 1 });
    const { outcomes, onOutcome } = collect();
    client.submit('raw', onOutcome);
    const worker = FakeVerifyWorker.instances[0];
    worker.holdAnswers = true;
    worker.ready();
    await vi.advanceTimersByTimeAsync(5);
    worker.answerRaw({
      type: 'verdicts',
      batchId: worker.requests[0].batchId,
      results: [{ valid: 'yes' }],
    });
    expect(outcomes).toEqual([{ status: 'fallback' }]);
    expect(client.state).toBe('unavailable');
  });

  it('gives every message exactly one outcome', async () => {
    const client = createClient({ workerCount: 1, flushDelayMs: 1 });
    const { outcomes, onOutcome } = collect();
    client.submit('a', onOutcome);
    client.submit('b', onOutcome);
    const worker = FakeVerifyWorker.instances[0];
    worker.ready();
    await vi.advanceTimersByTimeAsync(5);
    // A duplicate answer for the same batch is ignored.
    worker.answer(worker.requests[0]);
    await vi.advanceTimersByTimeAsync(5);
    expect(outcomes).toHaveLength(2);
    client.dispose();
  });
});
