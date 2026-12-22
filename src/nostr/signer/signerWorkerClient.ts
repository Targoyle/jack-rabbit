import { type Event as NostrEvent, type UnsignedEvent } from 'nostr-tools/pure';

import {
  isSignerErrorCode,
  SignerError,
  type LoginResult,
  type SignerErrorCode,
  type SignerRequest,
  type SignerRequestBody,
  type SignerRequestType,
  type SignerResponse,
  type SignerResults,
} from '@/nostr/signer/protocol';

/**
 * The main-thread side of the signer worker.
 *
 * Each login gets a new worker, and the worker is terminated when its session
 * ends for any reason (logout, a failed login, a crash). Terminating it
 * discards its memory, including whatever the wipe inside the worker missed.
 */

export type SignerWorkerLike = {
  postMessage: (message: SignerRequest, transfer: Transferable[]) => void;
  terminate: () => void;
  onmessage: ((ev: MessageEvent<SignerResponse>) => void) | null;
  onerror: ((ev: Event) => void) | null;
  onmessageerror: ((ev: Event) => void) | null;
};

export type SignerWorkerClientOptions = {
  createWorker?: () => SignerWorkerLike;
  /** Called when a session ended without a logout. The user has to enter the key again. */
  onSessionLost?: () => void;
  requestTimeoutMs?: number;
  /** Includes loading the worker script and the wasm module. */
  loginTimeoutMs?: number;
  logoutTimeoutMs?: number;
};

type Pending = {
  resolve: (result: SignerResults[SignerRequestType]) => void;
  reject: (err: SignerError) => void;
  timer: ReturnType<typeof setTimeout>;
};

const defaultCreateWorker = (): SignerWorkerLike =>
  new Worker(new URL('./signerWorker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as SignerWorkerLike;

/**
 * Both accepted forms of a secret key are ASCII. Writing the bytes one by one
 * leaves no other copy behind, unlike TextEncoder, whose result may be a view
 * of a larger buffer.
 */
const toAsciiBytes = (text: string): Uint8Array<ArrayBuffer> => {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code > 0x7f) {
      bytes.fill(0);
      throw new SignerError('invalid-secret-key');
    }
    bytes[i] = code;
  }
  return bytes;
};

export class SignerWorkerClient {
  private readonly createWorker: () => SignerWorkerLike;

  private readonly onSessionLost: () => void;

  private readonly requestTimeoutMs: number;

  private readonly loginTimeoutMs: number;

  private readonly logoutTimeoutMs: number;

  private worker: SignerWorkerLike | undefined;

  private hasSession = false;

  private pending = new Map<number, Pending>();

  private nextId = 1;

  constructor(options: SignerWorkerClientOptions = {}) {
    this.createWorker = options.createWorker ?? defaultCreateWorker;
    this.onSessionLost = options.onSessionLost ?? (() => {});
    this.requestTimeoutMs = options.requestTimeoutMs ?? 10_000;
    this.loginTimeoutMs = options.loginTimeoutMs ?? 30_000;
    this.logoutTimeoutMs = options.logoutTimeoutMs ?? 1_000;
  }

  /** Ends any previous session. The key is not kept here in any form. */
  async login(secretKey: string, wasmBaseUrl: string): Promise<LoginResult> {
    this.discardWorker('no-session');
    const { buffer: secret } = toAsciiBytes(secretKey.trim());

    let worker: SignerWorkerLike;
    try {
      worker = this.createWorker();
    } catch {
      new Uint8Array(secret).fill(0);
      throw new SignerError('worker-unavailable');
    }
    this.worker = worker;
    worker.onmessage = (ev) => this.handleMessage(worker, ev.data);
    worker.onerror = () => this.handleCrash(worker);
    worker.onmessageerror = () => this.handleCrash(worker);

    try {
      const result = await this.request(
        { type: 'login', secret, wasmBaseUrl },
        this.loginTimeoutMs,
        [secret],
      );
      if (this.worker === worker) this.hasSession = true;
      return result;
    } catch (err) {
      if (this.worker === worker) this.discardWorker('no-session');
      throw err;
    }
  }

  getPublicKey(): Promise<string> {
    return this.request({ type: 'getPublicKey' });
  }

  async signEvent(event: UnsignedEvent): Promise<NostrEvent> {
    // The tags may be proxies of a Solid store, which cannot be posted to a worker.
    const { pubkey, created_at, kind, content } = event;
    const tags = event.tags.map((tag) => [...tag]);
    return this.request({ type: 'signEvent', event: { pubkey, created_at, kind, tags, content } });
  }

  nip04Encrypt(pubkey: string, plaintext: string): Promise<string> {
    return this.request({ type: 'nip04Encrypt', pubkey, plaintext });
  }

  nip04Decrypt(pubkey: string, ciphertext: string): Promise<string> {
    return this.request({ type: 'nip04Decrypt', pubkey, ciphertext });
  }

  /** Always ends the session, even when the worker does not answer. */
  async logout(): Promise<void> {
    const { worker } = this;
    if (worker == null) return;
    this.hasSession = false;
    try {
      await this.request({ type: 'logout' }, this.logoutTimeoutMs);
    } catch {
      // Terminating the worker below discards the key anyway.
    }
    if (this.worker === worker) this.discardWorker('no-session');
  }

  private request<T extends SignerRequestType>(
    body: Extract<SignerRequestBody, { type: T }>,
    timeoutMs: number = this.requestTimeoutMs,
    transfer: Transferable[] = [],
  ): Promise<SignerResults[T]> {
    const { worker } = this;
    if (worker == null) return Promise.reject(new SignerError('no-session'));

    const id = this.nextId;
    this.nextId += 1;
    return new Promise<SignerResults[T]>((resolve, reject) => {
      // A timeout fails this request only. The session itself may be fine: a
      // computer that wakes from sleep can reach this before the answer does.
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new SignerError('timeout'));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (result) => resolve(result as SignerResults[T]),
        reject,
        timer,
      });
      try {
        worker.postMessage({ id, ...body }, transfer);
      } catch {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(new SignerError('invalid-request'));
      }
    });
  }

  private handleMessage(worker: SignerWorkerLike, response: SignerResponse): void {
    if (this.worker !== worker) return;
    const pending = this.pending.get(response?.id);
    if (pending == null) return;
    this.pending.delete(response.id);
    clearTimeout(pending.timer);

    if (response.ok) {
      pending.resolve(response.result);
      return;
    }
    const code = isSignerErrorCode(response.code) ? response.code : 'session-lost';
    pending.reject(new SignerError(code));
    if (code === 'session-lost' || code === 'no-session') this.loseSession();
  }

  private handleCrash(worker: SignerWorkerLike): void {
    if (this.worker !== worker) return;
    if (this.hasSession) this.loseSession();
    else this.discardWorker('worker-unavailable');
  }

  private loseSession(): void {
    const { hasSession } = this;
    this.discardWorker('session-lost');
    if (hasSession) this.onSessionLost();
  }

  private discardWorker(reason: SignerErrorCode): void {
    this.hasSession = false;
    this.worker?.terminate();
    this.worker = undefined;
    const abandoned = [...this.pending.values()];
    this.pending.clear();
    abandoned.forEach(({ reject, timer }) => {
      clearTimeout(timer);
      reject(new SignerError(reason));
    });
  }
}
