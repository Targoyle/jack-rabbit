import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeSignerWorker } from '@/nostr/signer/fakeSignerWorker';
import { nip07Signer } from '@/nostr/signer/signer';
import { createSignerStore, SIGNER_KIND_STORAGE_KEY } from '@/nostr/signer/signerStore';
import { alice, bob } from '@/nostr/signer/signerTestKeys';

// The rest of the environment stays Node.js, whose ArrayBuffer the fake worker clones.
vi.stubGlobal('window', new JSDOM('', { url: 'https://example.com/' }).window);

const createStore = () => createSignerStore({ createWorker: () => new FakeSignerWorker() });

const storedValues = () =>
  Object.fromEntries(
    Array.from({ length: window.localStorage.length }, (_, i) => {
      const key = window.localStorage.key(i) ?? '';
      return [key, window.localStorage.getItem(key)];
    }),
  );

describe('signer store', () => {
  beforeEach(() => {
    FakeSignerWorker.instances = [];
    window.localStorage.clear();
  });

  afterEach(() => {
    delete window.nostr;
  });

  it('uses the extension when nothing is stored', () => {
    const store = createStore();
    expect(store.signerKind()).toBe('nip07');
    expect(store.needsSecretKey()).toBe(false);
    expect(store.activeSigner()).toBe(nip07Signer);

    window.localStorage.setItem(SIGNER_KIND_STORAGE_KEY, 'something else');
    expect(createStore().signerKind()).toBe('nip07');
  });

  it('logs in with a secret key and stores only the kind of the signer', async () => {
    const store = createStore();
    await store.loginWithSecretKey(alice.nsec);
    expect(store.signerKind()).toBe('local');
    expect(store.localSession()).toEqual({ pubkey: alice.pubkey, backend: 'javascript' });
    expect(store.needsSecretKey()).toBe(false);
    expect(storedValues()).toEqual({ [SIGNER_KIND_STORAGE_KEY]: 'local' });
    expect(window.sessionStorage).toHaveLength(0);

    const signed = await store.activeSigner().signEvent({
      created_at: 1_700_000_000,
      kind: 1,
      tags: [],
      content: 'no pubkey, as NIP-07 allows',
    });
    expect(signed.pubkey).toBe(alice.pubkey);
  });

  it('asks for the key again after a reload', async () => {
    await createStore().loginWithSecretKey(alice.nsec);
    const reloaded = createStore();
    expect(reloaded.signerKind()).toBe('local');
    expect(reloaded.needsSecretKey()).toBe(true);
    // The extension must not step in for the account of the local signer.
    expect(reloaded.activeSigner()).not.toBe(nip07Signer);
    await expect(reloaded.activeSigner().nip04Encrypt(bob.pubkey, 'x')).rejects.toMatchObject({
      code: 'no-session',
    });
    await expect(
      reloaded.activeSigner().signEvent({ created_at: 1, kind: 1, tags: [], content: '' }),
    ).rejects.toMatchObject({ code: 'no-session' });
  });

  it('changes nothing when the login fails', async () => {
    const store = createStore();
    await expect(store.loginWithSecretKey('invalid')).rejects.toMatchObject({
      code: 'invalid-secret-key',
    });
    expect(store.signerKind()).toBe('nip07');
    expect(storedValues()).toEqual({});
  });

  it('asks for the key again when the worker crashes', async () => {
    const store = createStore();
    await store.loginWithSecretKey(alice.nsec);
    FakeSignerWorker.latest().crash();
    expect(store.signerKind()).toBe('local');
    expect(store.localSession()).toBeUndefined();
    expect(store.needsSecretKey()).toBe(true);
  });

  it('forgets the login on logout', async () => {
    const store = createStore();
    await store.loginWithSecretKey(alice.nsec);
    await store.logout();
    expect(FakeSignerWorker.latest().terminated).toBe(true);
    expect(store.localSession()).toBeUndefined();
    expect(store.signerKind()).toBe('nip07');
    expect(storedValues()).toEqual({});
    expect(createStore().needsSecretKey()).toBe(false);
  });

  it('switches to the extension and drops the local session', async () => {
    const store = createStore();
    await store.loginWithSecretKey(alice.nsec);
    store.loginWithExtension();
    expect(store.signerKind()).toBe('nip07');
    expect(store.localSession()).toBeUndefined();
    expect(store.activeSigner()).toBe(nip07Signer);
    expect(storedValues()).toEqual({ [SIGNER_KIND_STORAGE_KEY]: 'nip07' });
    await vi.waitFor(() => expect(FakeSignerWorker.latest().terminated).toBe(true));
  });
});

describe('NIP-07 signer', () => {
  afterEach(() => {
    delete window.nostr;
  });

  it('passes requests to the extension unchanged', async () => {
    const event = { id: 'x', pubkey: alice.pubkey, created_at: 1, kind: 1, tags: [], content: '' };
    const signEvent = vi.fn(async (ev: object) => ({ ...ev, sig: 'signed' }));
    const encrypt = vi.fn(async () => 'encrypted');
    const decrypt = vi.fn(async () => 'decrypted');
    window.nostr = { signEvent, nip04: { encrypt, decrypt } } as unknown as Window['nostr'];

    expect(await nip07Signer.signEvent(event)).toMatchObject({ sig: 'signed' });
    expect(signEvent.mock.calls[0][0]).toBe(event);
    expect(await nip07Signer.nip04Encrypt(bob.pubkey, 'a')).toBe('encrypted');
    expect(encrypt).toHaveBeenCalledWith(bob.pubkey, 'a');
    expect(await nip07Signer.nip04Decrypt(bob.pubkey, 'b')).toBe('decrypted');
    expect(decrypt).toHaveBeenCalledWith(bob.pubkey, 'b');
  });

  it('fails with the previous messages when the extension or NIP-04 is missing', async () => {
    const event = { created_at: 1, kind: 1, tags: [], content: '' };
    await expect(nip07Signer.signEvent(event)).rejects.toThrow('NIP-07 implementation not found');
    await expect(nip07Signer.nip04Encrypt(bob.pubkey, 'a')).rejects.toThrow(
      'NIP-07 implementation not found',
    );
    window.nostr = {} as Window['nostr'];
    await expect(nip07Signer.nip04Encrypt(bob.pubkey, 'a')).rejects.toThrow(
      'NIP-04 implementation not found',
    );
    await expect(nip07Signer.nip04Decrypt(bob.pubkey, 'a')).rejects.toThrow(
      'NIP-04 implementation not found',
    );
  });
});
