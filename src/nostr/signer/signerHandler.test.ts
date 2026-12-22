import { verifyEvent, type Event as NostrEvent } from 'nostr-tools/pure';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type LoginResult, type SignerResponse } from '@/nostr/signer/protocol';
import {
  createJavaScriptBackend,
  createWasmBackend,
  type SignerBackend,
} from '@/nostr/signer/signerBackend';
import { SignerHandler } from '@/nostr/signer/signerHandler';
import { alice, asciiBytes, bob } from '@/nostr/signer/signerTestKeys';
import { builtTiers, instantiateBuiltTier } from '@/wasm/builtTiers';
import { hasSignerExports } from '@/wasm/loader';

const wasmBaseUrl = 'https://example.com/wasm/';

const createTierBackend = async (): Promise<SignerBackend> => {
  const { core } = await instantiateBuiltTier(builtTiers[0]);
  if (!hasSignerExports(core)) throw new Error('the wasm module has no signer');
  return createWasmBackend(core);
};

const backends: [string, () => Promise<SignerBackend>][] = [
  ['javascript', async () => createJavaScriptBackend()],
  ...(builtTiers.length > 0
    ? [['wasm', createTierBackend] as [string, typeof createTierBackend]]
    : []),
];

const unsignedEvent = (overrides: Record<string, unknown> = {}) => ({
  pubkey: alice.pubkey,
  created_at: 1_700_000_000,
  kind: 1,
  tags: [['t', 'nostr']],
  content: 'hello',
  ...overrides,
});

const createSession = (loadBackend: (url: string) => Promise<SignerBackend>) => {
  const handler = new SignerHandler(loadBackend);
  let nextId = 0;
  const send = async (body: Record<string, unknown>): Promise<SignerResponse> => {
    nextId += 1;
    const id = nextId;
    const response = await handler.handle({ id, ...body });
    if (response == null) throw new Error('no response');
    expect(response.id).toBe(id);
    return response;
  };
  const login = (secret: string) =>
    send({ type: 'login', secret: asciiBytes(secret).buffer, wasmBaseUrl });
  return { handler, send, login };
};

const failure = (code: string) => ({ ok: false, code });

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(backends)('signer worker handler (%s)', (kind, loadBackend) => {
  it('logs in with an nsec or hex digits and returns the public key', async () => {
    const { login, send } = createSession(loadBackend);
    const expected: LoginResult = { pubkey: alice.pubkey, backend: kind as LoginResult['backend'] };
    expect(await login(alice.nsec)).toMatchObject({ ok: true, result: expected });
    expect(await login(alice.hex)).toMatchObject({ ok: true, result: expected });
    expect(await send({ type: 'getPublicKey' })).toMatchObject({ ok: true, result: alice.pubkey });
  });

  it('wipes the received buffer, whether or not the key is valid', async () => {
    const { send } = createSession(loadBackend);
    for (const text of [alice.nsec, `${alice.nsec}x`]) {
      const secret = asciiBytes(text);
      await send({ type: 'login', secret: secret.buffer, wasmBaseUrl });
      expect(secret.every((b) => b === 0)).toBe(true);
    }
  });

  it('signs an event with a valid signature', async () => {
    const { login, send } = createSession(loadBackend);
    await login(alice.nsec);
    const response = await send({ type: 'signEvent', event: unsignedEvent() });
    if (!response.ok) throw new Error(response.code);
    const event = response.result as NostrEvent;
    expect(event).toMatchObject(unsignedEvent());
    expect(verifyEvent({ ...event })).toBe(true);
  });

  it('computes the id itself and drops fields that are not signed', async () => {
    const { login, send } = createSession(loadBackend);
    await login(alice.nsec);
    const id = 'ab'.repeat(32);
    const response = await send({
      type: 'signEvent',
      event: unsignedEvent({ id, sig: 'cd'.repeat(64), note: 'extra' }),
    });
    if (!response.ok) throw new Error(response.code);
    const event = response.result as NostrEvent;
    expect(event.id).not.toBe(id);
    expect(Object.keys(event).sort()).toEqual(
      ['content', 'created_at', 'id', 'kind', 'pubkey', 'sig', 'tags'].sort(),
    );
    expect(verifyEvent({ ...event })).toBe(true);
  });

  it('refuses an event of another public key', async () => {
    const { login, send } = createSession(loadBackend);
    await login(alice.nsec);
    const event = unsignedEvent({ pubkey: bob.pubkey });
    expect(await send({ type: 'signEvent', event })).toMatchObject(failure('pubkey-mismatch'));
  });

  it('refuses malformed events', async () => {
    const { login, send } = createSession(loadBackend);
    await login(alice.nsec);
    const malformed: unknown[] = [
      undefined,
      null,
      'ab'.repeat(32),
      new Uint8Array(32),
      [],
      unsignedEvent({ pubkey: undefined }),
      unsignedEvent({ pubkey: alice.pubkey.toUpperCase() }),
      unsignedEvent({ pubkey: alice.pubkey.slice(1) }),
      unsignedEvent({ created_at: '1700000000' }),
      unsignedEvent({ created_at: 1.5 }),
      unsignedEvent({ created_at: -1 }),
      unsignedEvent({ created_at: Number.NaN }),
      unsignedEvent({ kind: -1 }),
      unsignedEvent({ kind: 65536 }),
      unsignedEvent({ kind: null }),
      unsignedEvent({ tags: undefined }),
      unsignedEvent({ tags: ['t'] }),
      unsignedEvent({ tags: [['t', 1]] }),
      unsignedEvent({ tags: [['t', undefined]] }),
      unsignedEvent({ content: undefined }),
      unsignedEvent({ content: { toString: () => 'x' } }),
    ];
    for (const event of malformed) {
      expect(await send({ type: 'signEvent', event })).toMatchObject(failure('invalid-event'));
    }
    // The session survives all of these.
    expect(await send({ type: 'signEvent', event: unsignedEvent() })).toMatchObject({ ok: true });
  });

  it('has no request that signs a digest or returns the key', async () => {
    const { login, send } = createSession(loadBackend);
    await login(alice.nsec);
    for (const type of [
      'sign',
      'signSchnorr',
      'getSecretKey',
      'constructor',
      '__proto__',
      1,
      undefined,
    ]) {
      const response = await send({ type, id32: 'ab'.repeat(32), event: unsignedEvent() });
      expect(response).toMatchObject(failure('invalid-request'));
    }
  });

  it('encrypts and decrypts NIP-04 messages', async () => {
    const sender = createSession(loadBackend);
    const recipient = createSession(async () => createJavaScriptBackend());
    await sender.login(alice.nsec);
    await recipient.login(bob.nsec);

    const encrypted = await sender.send({
      type: 'nip04Encrypt',
      pubkey: bob.pubkey,
      plaintext: 'こんにちは',
    });
    if (!encrypted.ok) throw new Error(encrypted.code);
    expect(
      await recipient.send({
        type: 'nip04Decrypt',
        pubkey: alice.pubkey,
        ciphertext: encrypted.result,
      }),
    ).toMatchObject({ ok: true, result: 'こんにちは' });

    const { send } = sender;
    const pubkey = bob.pubkey;
    expect(await send({ type: 'nip04Encrypt', pubkey, plaintext: '' })).toMatchObject({ ok: true });
    expect(await send({ type: 'nip04Decrypt', pubkey, ciphertext: 'x' })).toMatchObject(
      failure('decryption-failed'),
    );
    expect(
      await send({ type: 'nip04Encrypt', pubkey: 'f'.repeat(64), plaintext: 'x' }),
    ).toMatchObject(failure('encryption-failed'));
    expect(await send({ type: 'nip04Encrypt', pubkey: 'f', plaintext: 'x' })).toMatchObject(
      failure('invalid-request'),
    );
    expect(await send({ type: 'nip04Encrypt', pubkey, plaintext: 1 })).toMatchObject(
      failure('invalid-request'),
    );
  });

  it('refuses to use the key after a logout', async () => {
    const { login, send } = createSession(loadBackend);
    await login(alice.nsec);
    expect(await send({ type: 'logout' })).toMatchObject({ ok: true, result: null });
    const pubkey = bob.pubkey;
    for (const request of [
      { type: 'getPublicKey' },
      { type: 'signEvent', event: unsignedEvent() },
      { type: 'nip04Encrypt', pubkey, plaintext: 'x' },
      { type: 'nip04Decrypt', pubkey, ciphertext: 'x' },
    ]) {
      expect(await send(request)).toMatchObject(failure('no-session'));
    }
    expect(await login(bob.nsec)).toMatchObject({ ok: true, result: { pubkey: bob.pubkey } });
  });

  it('replaces the session on login and ends it when the new key is invalid', async () => {
    const { login, send } = createSession(loadBackend);
    await login(alice.nsec);
    await login(bob.nsec);
    expect(await send({ type: 'signEvent', event: unsignedEvent() })).toMatchObject(
      failure('pubkey-mismatch'),
    );
    expect(await login('invalid')).toMatchObject(failure('invalid-secret-key'));
    expect(await send({ type: 'getPublicKey' })).toMatchObject(failure('no-session'));
  });

  it('never puts the input or the key into a failure response or the console', async () => {
    const log = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    );
    const { login, send } = createSession(loadBackend);
    const badKey = alice.nsec.slice(0, -1) + (alice.nsec.endsWith('q') ? 'p' : 'q');
    const responses = [
      await login(badKey),
      await login(`${alice.hex}00`),
      await login(alice.nsec),
      await send({ type: 'signEvent', event: unsignedEvent({ pubkey: bob.pubkey }) }),
      await send({ type: 'signEvent', event: { secret: alice.hex } }),
      await send({ type: 'nip04Decrypt', pubkey: bob.pubkey, ciphertext: alice.hex }),
      await send({ type: alice.hex }),
    ];
    const text = JSON.stringify(responses);
    [alice.hex, alice.nsec, badKey, alice.nsec.slice(5, 25), '1111111111'].forEach((secret) => {
      expect(text).not.toContain(secret);
    });
    responses
      .filter((response) => !response.ok)
      .forEach((response) => expect(Object.keys(response).sort()).toEqual(['code', 'id', 'ok']));
    log.forEach((spy) => expect(spy).not.toHaveBeenCalled());
  });
});

describe('signer worker handler', () => {
  it('ignores messages without an id', async () => {
    const { handler } = createSession(async () => createJavaScriptBackend());
    for (const data of [undefined, null, 'login', 1, {}, { id: '1', type: 'logout' }]) {
      expect(await handler.handle(data)).toBeUndefined();
    }
  });

  it('answers requests before the first login with no-session', async () => {
    const loadBackend = vi.fn(async () => createJavaScriptBackend());
    const { send } = createSession(loadBackend);
    expect(await send({ type: 'getPublicKey' })).toMatchObject(failure('no-session'));
    expect(await send({ type: 'logout' })).toMatchObject({ ok: true });
    expect(loadBackend).not.toHaveBeenCalled();
  });

  it('refuses a login without a buffer', async () => {
    const { send } = createSession(async () => createJavaScriptBackend());
    expect(await send({ type: 'login', secret: alice.nsec, wasmBaseUrl })).toMatchObject(
      failure('invalid-request'),
    );
  });

  it('loads the backend once, so a later login cannot bring in other code', async () => {
    const loadBackend = vi.fn<(url: string) => Promise<SignerBackend>>(async () =>
      createJavaScriptBackend(),
    );
    const { login, send } = createSession(loadBackend);
    await login(alice.nsec);
    await send({
      type: 'login',
      secret: asciiBytes(bob.nsec).buffer,
      wasmBaseUrl: 'https://evil.example/wasm/',
    });
    expect(loadBackend.mock.calls).toEqual([[wasmBaseUrl]]);
  });

  it('handles requests in order, even while the backend is loading', async () => {
    const loading = Promise.withResolvers<SignerBackend>();
    const { login, send } = createSession(() => loading.promise);
    const responses = Promise.all([
      login(alice.nsec),
      send({ type: 'getPublicKey' }),
      send({ type: 'logout' }),
      send({ type: 'getPublicKey' }),
    ]);
    loading.resolve(createJavaScriptBackend());
    expect(await responses).toMatchObject([
      { ok: true, result: { pubkey: alice.pubkey } },
      { ok: true, result: alice.pubkey },
      { ok: true },
      failure('no-session'),
    ]);
  });

  it.each(['signEvent', 'nip04Encrypt', 'login'] as const)(
    'ends the session for good when the backend throws in %s',
    async (method) => {
      const backend = createJavaScriptBackend();
      const logout = vi.spyOn(backend, 'logout');
      const { login, send } = createSession(async () => backend);
      await login(alice.nsec);
      vi.spyOn(backend, method).mockImplementation(() => {
        throw new WebAssembly.RuntimeError(`unreachable ${alice.hex}`);
      });
      const requests = {
        signEvent: { type: 'signEvent', event: unsignedEvent() },
        nip04Encrypt: { type: 'nip04Encrypt', pubkey: bob.pubkey, plaintext: 'x' },
        login: { type: 'login', secret: asciiBytes(bob.nsec).buffer, wasmBaseUrl },
      };
      const response = await send(requests[method]);
      expect(response).toEqual({ id: response.id, ...failure('session-lost') });
      expect(logout).toHaveBeenCalled();
      expect(await send({ type: 'getPublicKey' })).toMatchObject(failure('session-lost'));
      expect(await login(alice.nsec)).toMatchObject(failure('session-lost'));
    },
  );

  it('ends the session when the backend cannot even log out', async () => {
    const backend = createJavaScriptBackend();
    const { login, send } = createSession(async () => backend);
    await login(alice.nsec);
    vi.spyOn(backend, 'logout').mockImplementation(() => {
      throw new WebAssembly.RuntimeError('unreachable');
    });
    expect(await send({ type: 'logout' })).toMatchObject(failure('session-lost'));
    expect(await send({ type: 'getPublicKey' })).toMatchObject(failure('session-lost'));
  });
});
