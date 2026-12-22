import { getEventHash, type Event as NostrEvent, type UnsignedEvent } from 'nostr-tools/pure';

import {
  SignerError,
  type SignerErrorCode,
  type SignerRequestType,
  type SignerResponse,
  type SignerResults,
} from '@/nostr/signer/protocol';
import { type SignerBackend } from '@/nostr/signer/signerBackend';

/**
 * The part of the signer worker that decides what may be done with the key,
 * separated from the worker entry point (signerWorker.ts) so that it can be
 * tested. Everything that arrives here is untrusted: any script on the page
 * can post messages to the worker.
 */

const PUBKEY_PATTERN = /^[0-9a-f]{64}$/;
const MAX_KIND = 65535;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value != null;

const isTags = (value: unknown): value is string[][] =>
  Array.isArray(value) &&
  value.every((tag) => Array.isArray(tag) && tag.every((item) => typeof item === 'string'));

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** Checks the field types and drops every field that is not part of the signed content. */
const parseUnsignedEvent = (value: unknown): UnsignedEvent => {
  if (isRecord(value)) {
    const { pubkey, created_at, kind, tags, content } = value;
    if (
      typeof pubkey === 'string' &&
      PUBKEY_PATTERN.test(pubkey) &&
      isCount(created_at) &&
      isCount(kind) &&
      kind <= MAX_KIND &&
      isTags(tags) &&
      typeof content === 'string'
    ) {
      return { pubkey, created_at, kind, tags, content };
    }
  }
  throw new SignerError('invalid-event');
};

const parseString = (value: unknown): string => {
  if (typeof value !== 'string') throw new SignerError('invalid-request');
  return value;
};

const parsePubkey = (value: unknown): string => {
  const pubkey = parseString(value);
  if (!PUBKEY_PATTERN.test(pubkey)) throw new SignerError('invalid-request');
  return pubkey;
};

const orThrow = <T>(result: T | undefined, code: SignerErrorCode): T => {
  if (result === undefined) throw new SignerError(code);
  return result;
};

type Result = SignerResults[SignerRequestType];

export class SignerHandler {
  private backend: SignerBackend | undefined;

  private pubkey: string | undefined;

  private broken = false;

  private queue: Promise<unknown> = Promise.resolve();

  /**
   * `loadBackend` runs once, at the first login, before any key is stored. The
   * URL it receives decides which code runs next to the key, so a later login
   * must not be able to change it.
   */
  constructor(private readonly loadBackend: (wasmBaseUrl: string) => Promise<SignerBackend>) {}

  /** Requests are handled one at a time, in the order they arrived. */
  handle(data: unknown): Promise<SignerResponse | undefined> {
    const response = this.queue.then(() => this.respond(data));
    this.queue = response;
    return response;
  }

  private async respond(data: unknown): Promise<SignerResponse | undefined> {
    if (!isRecord(data) || typeof data.id !== 'number') return undefined;
    const { id } = data;
    try {
      return { id, ok: true, result: await this.run(data) };
    } catch (err) {
      if (err instanceof SignerError) return { id, ok: false, code: err.code };
      // The backend threw. After a wasm trap its memory cannot be trusted, so
      // the session ends here. The error itself is dropped: its text might
      // have been built from the input.
      this.breakSession();
      return { id, ok: false, code: 'session-lost' };
    }
  }

  private async run(request: Record<string, unknown>): Promise<Result> {
    if (request.type === 'login') return this.login(request.secret, request.wasmBaseUrl);
    if (request.type === 'logout') return this.logout();

    const { backend, pubkey } = this;
    if (this.broken) throw new SignerError('session-lost');
    if (backend == null || pubkey == null) throw new SignerError('no-session');

    switch (request.type) {
      case 'getPublicKey':
        return pubkey;
      case 'signEvent':
        return this.signEvent(backend, pubkey, parseUnsignedEvent(request.event));
      case 'nip04Encrypt':
        return orThrow(
          await backend.nip04Encrypt(parsePubkey(request.pubkey), parseString(request.plaintext)),
          'encryption-failed',
        );
      case 'nip04Decrypt':
        return orThrow(
          await backend.nip04Decrypt(parsePubkey(request.pubkey), parseString(request.ciphertext)),
          'decryption-failed',
        );
      default:
        throw new SignerError('invalid-request');
    }
  }

  private async login(secret: unknown, wasmBaseUrl: unknown): Promise<Result> {
    if (!(secret instanceof ArrayBuffer)) throw new SignerError('invalid-request');
    const bytes = new Uint8Array(secret);
    try {
      if (this.broken) throw new SignerError('session-lost');
      this.backend ??= await this.loadBackend(parseString(wasmBaseUrl));
      this.pubkey = undefined;
      this.pubkey = orThrow(this.backend.login(bytes), 'invalid-secret-key');
      return { pubkey: this.pubkey, backend: this.backend.kind };
    } finally {
      bytes.fill(0);
    }
  }

  private logout(): null {
    this.pubkey = undefined;
    this.backend?.logout();
    return null;
  }

  private signEvent(backend: SignerBackend, pubkey: string, event: UnsignedEvent): NostrEvent {
    if (event.pubkey !== pubkey) throw new SignerError('pubkey-mismatch');
    const id = getEventHash(event);
    const sig = backend.signEvent(event, id);
    // A valid id and a live session always give a signature.
    if (sig == null) throw new Error('the backend returned no signature');
    return { ...event, id, sig };
  }

  private breakSession(): void {
    this.broken = true;
    this.pubkey = undefined;
    try {
      this.backend?.logout();
    } catch {
      // The wasm instance is beyond use. The client terminates the worker,
      // which discards its memory.
    }
    this.backend = undefined;
  }
}
