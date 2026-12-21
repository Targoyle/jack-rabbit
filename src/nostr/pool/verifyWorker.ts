import { initNostrWasm } from 'nostr-wasm';

import { EventVerifier, type EventVerdict } from '@/nostr/pool/eventVerifier';

/**
 * Worker entry point for event signature verification.
 *
 * Protocol (see verifyWorkerClient.ts for the other side):
 * - in:  { type: 'verify', batchId: number, raws: string[] }
 * - out: { type: 'ready' } once nostr-wasm is initialized
 * - out: { type: 'init-error', message: string } when initialization failed
 * - out: { type: 'verdicts', batchId: number, results: EventVerdict[] }
 */

export type VerifyRequest = {
  type: 'verify';
  batchId: number;
  raws: string[];
};

export type VerifyResponse =
  | { type: 'ready' }
  | { type: 'init-error'; message: string }
  | { type: 'verdicts'; batchId: number; results: EventVerdict[] };

const scope = self as unknown as {
  postMessage: (message: VerifyResponse) => void;
  onmessage: ((ev: MessageEvent<VerifyRequest>) => void) | null;
};

let verifier: EventVerifier | undefined;
const queued: VerifyRequest[] = [];

const handle = (request: VerifyRequest) => {
  if (verifier == null) {
    queued.push(request);
    return;
  }
  const results = request.raws.map((raw) => {
    try {
      return verifier?.verifyRawMessage(raw) ?? { valid: false };
    } catch {
      return { valid: false };
    }
  });
  scope.postMessage({ type: 'verdicts', batchId: request.batchId, results });
};

scope.onmessage = (ev) => {
  if (ev.data?.type === 'verify') handle(ev.data);
};

initNostrWasm()
  .then((nw) => {
    verifier = new EventVerifier((event) => nw.verifyEvent(event));
    scope.postMessage({ type: 'ready' });
    queued.splice(0).forEach(handle);
  })
  .catch((err: unknown) => {
    scope.postMessage({
      type: 'init-error',
      message: err instanceof Error ? err.message : String(err),
    });
  });
