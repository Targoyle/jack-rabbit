import type { EventVerdict } from '@/nostr/pool/eventVerifier';
import type { VerifyRequest, VerifyResponse } from '@/nostr/pool/verifyWorker';

/**
 * A small pool of workers that verify event signatures off the main thread.
 *
 * Raw relay messages are batched (by count, by size, or after a short wait)
 * and sent to the least busy worker. Every submitted message gets exactly
 * one outcome:
 *
 * - `verified`: a worker checked the id hash and the signature.
 * - `fallback`: no worker could check it (workers unavailable, failed to
 *   start, crashed, or did not answer in time). The caller must then verify
 *   it synchronously; nothing is ever passed through unchecked.
 */

export type VerifyOutcome =
  { status: 'verified'; valid: boolean; key?: string } | { status: 'fallback' };

export type WorkerLike = {
  postMessage: (message: VerifyRequest) => void;
  terminate: () => void;
  onmessage: ((ev: MessageEvent<VerifyResponse>) => void) | null;
  onerror: ((ev: Event) => void) | null;
  onmessageerror: ((ev: Event) => void) | null;
};

export type VerifyWorkerClientOptions = {
  createWorker?: () => WorkerLike;
  workerCount?: number;
  batchSize?: number;
  batchBytes?: number;
  flushDelayMs?: number;
  batchTimeoutMs?: number;
  initTimeoutMs?: number;
};

type PendingItem = {
  raw: string;
  onOutcome: (outcome: VerifyOutcome) => void;
  attempts: number;
};

type Batch = {
  id: number;
  items: PendingItem[];
  timer: ReturnType<typeof setTimeout>;
};

type WorkerSlot = {
  worker: WorkerLike;
  ready: boolean;
  dead: boolean;
  inFlight: Map<number, Batch>;
  initTimer: ReturnType<typeof setTimeout>;
};

// Two batches keep a worker busy across the message round trip without
// letting the first worker to start take the whole backlog.
const MAX_IN_FLIGHT_PER_WORKER = 2;

const defaultWorkerCount = (): number => {
  const cores = typeof navigator === 'undefined' ? undefined : navigator.hardwareConcurrency;
  if (cores == null || cores < 2) return 1;
  return Math.min(cores - 1, 4);
};

const defaultCreateWorker = (): WorkerLike =>
  new Worker(new URL('./verifyWorker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as WorkerLike;

export class VerifyWorkerClient {
  private readonly createWorker: () => WorkerLike;

  private readonly workerCount: number;

  private readonly batchSize: number;

  private readonly batchBytes: number;

  private readonly flushDelayMs: number;

  private readonly batchTimeoutMs: number;

  private readonly initTimeoutMs: number;

  private slots: WorkerSlot[] = [];

  private spawned = false;

  private unavailable = false;

  private pending: PendingItem[] = [];

  private pendingBytes = 0;

  private flushTimer: ReturnType<typeof setTimeout> | undefined;

  private nextBatchId = 1;

  constructor(options: VerifyWorkerClientOptions = {}) {
    this.createWorker = options.createWorker ?? defaultCreateWorker;
    this.workerCount = Math.max(1, options.workerCount ?? defaultWorkerCount());
    this.batchSize = options.batchSize ?? 16;
    this.batchBytes = options.batchBytes ?? 256 * 1024;
    this.flushDelayMs = options.flushDelayMs ?? 2;
    this.batchTimeoutMs = options.batchTimeoutMs ?? 5_000;
    this.initTimeoutMs = options.initTimeoutMs ?? 5_000;
  }

  /** `starting` also covers "not spawned yet": the first submit spawns. */
  get state(): 'starting' | 'ready' | 'unavailable' {
    if (this.unavailable) return 'unavailable';
    return this.slots.some((slot) => slot.ready && !slot.dead) ? 'ready' : 'starting';
  }

  submit(raw: string, onOutcome: (outcome: VerifyOutcome) => void): void {
    if (this.unavailable) {
      onOutcome({ status: 'fallback' });
      return;
    }
    this.spawn();
    if (this.unavailable) {
      onOutcome({ status: 'fallback' });
      return;
    }
    this.pending.push({ raw, onOutcome, attempts: 0 });
    this.pendingBytes += raw.length;
    if (this.pending.length >= this.batchSize || this.pendingBytes >= this.batchBytes) {
      this.flush();
    } else {
      this.scheduleFlush();
    }
  }

  dispose(): void {
    const items = this.collectAllItems();
    this.slots.forEach((slot) => this.terminate(slot));
    this.slots = [];
    this.unavailable = true;
    items.forEach((item) => item.onOutcome({ status: 'fallback' }));
  }

  private spawn(): void {
    if (this.spawned) return;
    this.spawned = true;
    for (let i = 0; i < this.workerCount; i += 1) {
      let worker: WorkerLike;
      try {
        worker = this.createWorker();
      } catch {
        continue;
      }
      const slot: WorkerSlot = {
        worker,
        ready: false,
        dead: false,
        inFlight: new Map(),
        initTimer: setTimeout(() => this.killSlot(slot), this.initTimeoutMs),
      };
      worker.onmessage = (ev) => this.handleMessage(slot, ev.data);
      worker.onerror = () => this.killSlot(slot);
      worker.onmessageerror = () => this.killSlot(slot);
      this.slots.push(slot);
    }
    if (this.slots.length === 0) this.unavailable = true;
  }

  private scheduleFlush(): void {
    if (this.flushTimer != null) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = undefined;
      this.flush();
    }, this.flushDelayMs);
  }

  private flush(): void {
    if (this.flushTimer != null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = undefined;
    }
    while (this.pending.length > 0) {
      const slot = this.leastBusySlot();
      if (slot == null) return;
      const items: PendingItem[] = [];
      let bytes = 0;
      while (
        this.pending.length > 0 &&
        items.length < this.batchSize &&
        (items.length === 0 || bytes + this.pending[0].raw.length <= this.batchBytes)
      ) {
        const item = this.pending.shift() as PendingItem;
        items.push(item);
        bytes += item.raw.length;
        this.pendingBytes -= item.raw.length;
      }
      const batch: Batch = {
        id: this.nextBatchId,
        items,
        timer: setTimeout(() => this.killSlot(slot), this.batchTimeoutMs),
      };
      this.nextBatchId += 1;
      items.forEach((item) => {
        item.attempts += 1;
      });
      slot.inFlight.set(batch.id, batch);
      try {
        slot.worker.postMessage({
          type: 'verify',
          batchId: batch.id,
          raws: items.map((item) => item.raw),
        });
      } catch {
        this.killSlot(slot);
        return;
      }
    }
  }

  private leastBusySlot(): WorkerSlot | undefined {
    let best: WorkerSlot | undefined;
    this.slots.forEach((slot) => {
      if (slot.dead || !slot.ready) return;
      if (slot.inFlight.size >= MAX_IN_FLIGHT_PER_WORKER) return;
      if (best == null || slot.inFlight.size < best.inFlight.size) best = slot;
    });
    return best;
  }

  private handleMessage(slot: WorkerSlot, data: VerifyResponse): void {
    if (slot.dead || data == null || typeof data !== 'object') return;
    if (data.type === 'ready') {
      slot.ready = true;
      clearTimeout(slot.initTimer);
      this.flush();
      return;
    }
    if (data.type === 'init-error') {
      this.killSlot(slot);
      return;
    }
    if (data.type !== 'verdicts') return;
    const batch = slot.inFlight.get(data.batchId);
    if (batch == null) return;
    if (!this.isWellFormed(data.results, batch.items.length)) {
      // A malformed answer means this worker cannot be trusted with the rest.
      this.killSlot(slot);
      return;
    }
    slot.inFlight.delete(batch.id);
    clearTimeout(batch.timer);
    batch.items.forEach((item, index) => {
      const result = data.results[index];
      item.onOutcome(
        result.valid
          ? { status: 'verified', valid: true, key: result.key }
          : { status: 'verified', valid: false },
      );
    });
    this.flush();
  }

  private isWellFormed(results: EventVerdict[], expected: number): boolean {
    return (
      Array.isArray(results) &&
      results.length === expected &&
      results.every(
        (result) =>
          result != null &&
          typeof result === 'object' &&
          typeof result.valid === 'boolean' &&
          (result.key === undefined || typeof result.key === 'string'),
      )
    );
  }

  /**
   * Removes a worker after an error, a timeout, or a malformed answer.
   * Its batches go back to the queue for the surviving workers; when none
   * survive (or a batch has already been tried on every worker), the items
   * fall back to synchronous verification by the caller.
   */
  private killSlot(slot: WorkerSlot): void {
    if (slot.dead) return;
    const orphaned = [...slot.inFlight.values()].flatMap((batch) => {
      clearTimeout(batch.timer);
      return batch.items;
    });
    slot.inFlight.clear();
    this.terminate(slot);
    this.slots = this.slots.filter((other) => other !== slot);

    const survivors = this.slots.length > 0;
    const retry: PendingItem[] = [];
    orphaned.forEach((item) => {
      if (survivors && item.attempts < this.workerCount) retry.push(item);
      else item.onOutcome({ status: 'fallback' });
    });
    if (retry.length > 0) {
      this.pending = [...retry, ...this.pending];
      this.pendingBytes += retry.reduce((sum, item) => sum + item.raw.length, 0);
    }
    if (!survivors) {
      this.becomeUnavailable();
      return;
    }
    this.flush();
  }

  private becomeUnavailable(): void {
    this.unavailable = true;
    if (this.flushTimer != null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = undefined;
    }
    const items = this.pending;
    this.pending = [];
    this.pendingBytes = 0;
    items.forEach((item) => item.onOutcome({ status: 'fallback' }));
  }

  private collectAllItems(): PendingItem[] {
    const items = [...this.pending];
    this.pending = [];
    this.pendingBytes = 0;
    this.slots.forEach((slot) => {
      slot.inFlight.forEach((batch) => {
        clearTimeout(batch.timer);
        items.push(...batch.items);
      });
      slot.inFlight.clear();
    });
    if (this.flushTimer != null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = undefined;
    }
    return items;
  }

  private terminate(slot: WorkerSlot): void {
    slot.dead = true;
    clearTimeout(slot.initTimer);
    try {
      slot.worker.terminate();
    } catch {
      // The worker is already gone; there is nothing to clean up.
    }
  }
}
