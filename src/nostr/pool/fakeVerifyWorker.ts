import type { EventVerdict } from '@/nostr/pool/eventVerifier';
import type { VerifyRequest, VerifyResponse } from '@/nostr/pool/verifyWorker';
import type { WorkerLike } from '@/nostr/pool/verifyWorkerClient';

/**
 * Test helper: a verify worker whose answers the test controls.
 * By default it accepts every event; `verdictFor` decides per raw message.
 */
export class FakeVerifyWorker implements WorkerLike {
  static instances: FakeVerifyWorker[] = [];

  onmessage: ((ev: MessageEvent<VerifyResponse>) => void) | null = null;

  onerror: ((ev: Event) => void) | null = null;

  onmessageerror: ((ev: Event) => void) | null = null;

  requests: VerifyRequest[] = [];

  terminated = false;

  /** When set, requests are held until the test answers them. */
  holdAnswers = false;

  verdictFor: (raw: string) => EventVerdict = () => ({ valid: true });

  constructor() {
    FakeVerifyWorker.instances.push(this);
  }

  postMessage(message: VerifyRequest): void {
    this.requests.push(message);
    if (!this.holdAnswers) {
      queueMicrotask(() => this.answer(message));
    }
  }

  terminate(): void {
    this.terminated = true;
  }

  // Test controls, acting as the worker would.
  ready() {
    this.emit({ type: 'ready' });
  }

  initError(message = 'init failed') {
    this.emit({ type: 'init-error', message });
  }

  fail() {
    this.onerror?.(new Event('error'));
  }

  answer(request: VerifyRequest) {
    this.emit({
      type: 'verdicts',
      batchId: request.batchId,
      results: request.raws.map((raw) => this.verdictFor(raw)),
    });
  }

  answerRaw(data: unknown) {
    this.onmessage?.({ data } as MessageEvent<VerifyResponse>);
  }

  private emit(data: VerifyResponse) {
    this.onmessage?.({ data } as MessageEvent<VerifyResponse>);
  }
}
