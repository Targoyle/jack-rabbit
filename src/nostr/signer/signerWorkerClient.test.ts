import { getEventHash, verifyEvent, type UnsignedEvent } from 'nostr-tools/pure';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeSignerWorker } from '@/nostr/signer/fakeSignerWorker';
import { SignerError } from '@/nostr/signer/protocol';
import { alice, bob } from '@/nostr/signer/signerTestKeys';
import { SignerWorkerClient } from '@/nostr/signer/signerWorkerClient';

const wasmBaseUrl = 'https://example.com/wasm/';

const createClient = (options: ConstructorParameters<typeof SignerWorkerClient>[0] = {}) => {
  const onSessionLost = vi.fn();
  const client = new SignerWorkerClient({
    createWorker: () => new FakeSignerWorker(),
    onSessionLost,
    ...options,
  });
  return { client, onSessionLost, login: () => client.login(alice.nsec, wasmBaseUrl) };
};

const event: UnsignedEvent = {
  pubkey: alice.pubkey,
  created_at: 1_700_000_000,
  kind: 1,
  tags: [['t', 'nostr']],
  content: 'hello',
};

const failure = (code: string) => expect.objectContaining({ name: 'SignerError', code });

describe('signer worker client', () => {
  beforeEach(() => {
    FakeSignerWorker.instances = [];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts the worker at login, not before', async () => {
    const { client, login } = createClient();
    await expect(client.signEvent(event)).rejects.toEqual(failure('no-session'));
    await client.logout();
    expect(FakeSignerWorker.instances).toHaveLength(0);

    expect(await login()).toEqual({ pubkey: alice.pubkey, backend: 'javascript' });
    expect(FakeSignerWorker.instances).toHaveLength(1);
    expect(await client.getPublicKey()).toBe(alice.pubkey);
  });

  it('transfers the key to the worker and leaves no copy in the client', async () => {
    const posted: ArrayBuffer[] = [];
    const { client } = createClient({
      createWorker: () => {
        const worker = new FakeSignerWorker();
        const postMessage = worker.postMessage.bind(worker);
        worker.postMessage = (message, transfer) => {
          if (message.type === 'login') {
            posted.push(message.secret);
            expect(transfer).toEqual([message.secret]);
          }
          postMessage(message, transfer);
        };
        return worker;
      },
    });
    await client.login(`  ${alice.nsec}\n`, wasmBaseUrl);

    expect(posted).toHaveLength(1);
    // A transferred buffer is detached: the main thread cannot read it any more.
    expect(posted[0].byteLength).toBe(0);

    const text = JSON.stringify(client, (key, value: unknown) =>
      key === 'worker' ? undefined : value,
    );
    expect(text).not.toContain(alice.nsec);
    expect(text).not.toContain(alice.hex);
  });

  it('signs events and handles NIP-04', async () => {
    const { client, login } = createClient();
    await login();
    const signed = await client.signEvent(event);
    expect(signed.id).toBe(getEventHash(event));
    expect(verifyEvent({ ...signed })).toBe(true);

    const encrypted = await client.nip04Encrypt(bob.pubkey, 'hello');
    expect(await client.nip04Decrypt(bob.pubkey, encrypted)).toBe('hello');
  });

  it('accepts events with proxied tags, such as those from a Solid store', async () => {
    const { client, login } = createClient();
    await login();
    const proxied = new Proxy([new Proxy(['t', 'nostr'], {})], {});
    expect(() => structuredClone(proxied)).toThrow();
    const signed = await client.signEvent({ ...event, tags: proxied });
    expect(verifyEvent({ ...signed })).toBe(true);
  });

  it('reports refusals without ending the session', async () => {
    const { client, onSessionLost, login } = createClient();
    await login();
    await expect(client.signEvent({ ...event, pubkey: bob.pubkey })).rejects.toEqual(
      failure('pubkey-mismatch'),
    );
    await expect(client.nip04Decrypt(bob.pubkey, 'x')).rejects.toEqual(
      failure('decryption-failed'),
    );
    expect(onSessionLost).not.toHaveBeenCalled();
    expect(await client.getPublicKey()).toBe(alice.pubkey);
  });

  it('discards the worker when the login fails', async () => {
    const { client, onSessionLost } = createClient();
    for (const secret of [alice.nsec.slice(0, -1), 'ｎｓｅｃ', '', `${alice.hex}00`]) {
      const error: unknown = await client.login(secret, wasmBaseUrl).catch((err: unknown) => err);
      expect(error).toEqual(failure('invalid-secret-key'));
      if (secret.length > 0) expect(String(error)).not.toContain(secret);
    }
    expect(FakeSignerWorker.instances.every((worker) => worker.terminated)).toBe(true);
    await expect(client.getPublicKey()).rejects.toEqual(failure('no-session'));
    expect(onSessionLost).not.toHaveBeenCalled();
  });

  it('fails the login when the worker cannot start', async () => {
    const { client } = createClient({
      createWorker: () => {
        throw new Error('blocked');
      },
    });
    await expect(client.login(alice.nsec, wasmBaseUrl)).rejects.toEqual(
      failure('worker-unavailable'),
    );

    const { client: other, onSessionLost } = createClient({
      createWorker: () => {
        const worker = new FakeSignerWorker();
        worker.silent = true;
        queueMicrotask(() => worker.crash());
        return worker;
      },
    });
    await expect(other.login(alice.nsec, wasmBaseUrl)).rejects.toEqual(
      failure('worker-unavailable'),
    );
    expect(FakeSignerWorker.latest().terminated).toBe(true);
    expect(onSessionLost).not.toHaveBeenCalled();
  });

  it('gives up a login that takes too long, together with its worker', async () => {
    vi.useFakeTimers();
    const { client } = createClient({
      loginTimeoutMs: 500,
      createWorker: () => {
        const worker = new FakeSignerWorker();
        worker.silent = true;
        return worker;
      },
    });
    const login = expect(client.login(alice.nsec, wasmBaseUrl)).rejects.toEqual(failure('timeout'));
    await vi.advanceTimersByTimeAsync(500);
    await login;
    expect(FakeSignerWorker.latest().terminated).toBe(true);
  });

  it('fails a request that is not answered, but keeps the session', async () => {
    vi.useFakeTimers();
    const { client, onSessionLost, login } = createClient({ requestTimeoutMs: 500 });
    await login();
    const worker = FakeSignerWorker.latest();

    worker.silent = true;
    const request = expect(client.signEvent(event)).rejects.toEqual(failure('timeout'));
    await vi.advanceTimersByTimeAsync(500);
    await request;
    // A late answer is ignored.
    worker.answer({ id: worker.requests.at(-1)?.id, ok: true, result: null });

    worker.silent = false;
    expect(await client.getPublicKey()).toBe(alice.pubkey);
    expect(worker.terminated).toBe(false);
    expect(onSessionLost).not.toHaveBeenCalled();
  });

  it('loses the session when the worker crashes', async () => {
    const { client, onSessionLost, login } = createClient();
    await login();
    const worker = FakeSignerWorker.latest();
    worker.silent = true;
    const requests = [client.signEvent(event), client.getPublicKey()];
    worker.crash();
    worker.crash();
    for (const request of requests) {
      await expect(request).rejects.toEqual(failure('session-lost'));
    }
    expect(worker.terminated).toBe(true);
    expect(onSessionLost).toHaveBeenCalledTimes(1);
    await expect(client.getPublicKey()).rejects.toEqual(failure('no-session'));

    // Entering the key again starts over with a new worker.
    await login();
    expect(FakeSignerWorker.latest()).not.toBe(worker);
    expect(await client.getPublicKey()).toBe(alice.pubkey);
  });

  it('loses the session when the backend throws', async () => {
    const { client, onSessionLost, login } = createClient();
    await login();
    const worker = FakeSignerWorker.latest();
    vi.spyOn(worker.backend, 'signEvent').mockImplementation(() => {
      throw new WebAssembly.RuntimeError('unreachable');
    });
    await expect(client.signEvent(event)).rejects.toEqual(failure('session-lost'));
    expect(worker.terminated).toBe(true);
    expect(onSessionLost).toHaveBeenCalledTimes(1);
  });

  it('wipes the key and terminates the worker on logout', async () => {
    const { client, onSessionLost, login } = createClient();
    await login();
    const worker = FakeSignerWorker.latest();
    const wipe = vi.spyOn(worker.backend, 'logout');
    await client.logout();
    expect(wipe).toHaveBeenCalled();
    expect(worker.terminated).toBe(true);
    expect(onSessionLost).not.toHaveBeenCalled();
    await expect(client.signEvent(event)).rejects.toEqual(failure('no-session'));
  });

  it('terminates the worker on logout even when it does not answer', async () => {
    vi.useFakeTimers();
    const { client, login } = createClient({ logoutTimeoutMs: 100 });
    await login();
    const worker = FakeSignerWorker.latest();
    worker.silent = true;
    const logout = client.logout();
    await vi.advanceTimersByTimeAsync(100);
    await logout;
    expect(worker.terminated).toBe(true);
  });

  it('gives each login its own worker', async () => {
    const { client, onSessionLost, login } = createClient();
    await login();
    const first = FakeSignerWorker.latest();
    expect((await client.login(bob.nsec, wasmBaseUrl)).pubkey).toBe(bob.pubkey);
    expect(first.terminated).toBe(true);
    expect(await client.getPublicKey()).toBe(bob.pubkey);
    expect(onSessionLost).not.toHaveBeenCalled();
  });

  it('uses fixed texts for errors', () => {
    expect(new SignerError('invalid-secret-key').message).toBe('the secret key is not valid');
  });
});
