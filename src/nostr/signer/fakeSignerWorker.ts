import { type SignerRequest, type SignerResponse } from '@/nostr/signer/protocol';
import { createJavaScriptBackend } from '@/nostr/signer/signerBackend';
import { SignerHandler } from '@/nostr/signer/signerHandler';
import { type SignerWorkerLike } from '@/nostr/signer/signerWorkerClient';

/**
 * Test helper: a signer worker that runs the real request handler in the same
 * thread. Messages are cloned and buffers are transferred as in a browser.
 */
export class FakeSignerWorker implements SignerWorkerLike {
  static instances: FakeSignerWorker[] = [];

  onmessage: ((ev: MessageEvent<SignerResponse>) => void) | null = null;

  onerror: ((ev: Event) => void) | null = null;

  onmessageerror: ((ev: Event) => void) | null = null;

  requests: SignerRequest[] = [];

  terminated = false;

  /** When set, requests are received but never answered. */
  silent = false;

  readonly backend = createJavaScriptBackend();

  private readonly handler = new SignerHandler(async () => this.backend);

  constructor() {
    FakeSignerWorker.instances.push(this);
  }

  static latest(): FakeSignerWorker {
    const worker = FakeSignerWorker.instances.at(-1);
    if (worker == null) throw new Error('no worker was created');
    return worker;
  }

  postMessage(message: SignerRequest, transfer: Transferable[]): void {
    const received = structuredClone(message, { transfer });
    this.requests.push(received);
    if (this.silent) return;
    void this.handler.handle(received).then((response) => {
      if (response != null) this.answer(response);
    });
  }

  terminate(): void {
    this.terminated = true;
  }

  // Test controls, acting as the worker would.
  answer(response: unknown): void {
    if (this.terminated) return;
    this.onmessage?.({ data: structuredClone(response) } as MessageEvent<SignerResponse>);
  }

  crash(): void {
    this.onerror?.(new Event('error'));
  }
}
