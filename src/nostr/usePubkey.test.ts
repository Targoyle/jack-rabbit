import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeSignerWorker } from '@/nostr/signer/fakeSignerWorker';
import { alice, bob } from '@/nostr/signer/signerTestKeys';

// Node.js would load the server build of Solid, in which onMount does nothing.
vi.mock('solid-js', () => import('solid-js/dist/solid.js' as 'solid-js'));

vi.stubGlobal('window', new JSDOM('', { url: 'https://example.com/' }).window);
vi.stubGlobal('Worker', FakeSignerWorker);

const loadModules = async () => {
  vi.resetModules();
  const store = await import('@/nostr/signer/signerStore');
  const { default: usePubkey } = await import('@/nostr/usePubkey');
  const { createRoot } = await import('solid-js');
  const mount = () => createRoot((dispose) => ({ pubkey: usePubkey(), dispose }));
  return { store, mount };
};

describe('usePubkey', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    delete window.nostr;
    vi.useRealTimers();
  });

  it('asks the extension by default', async () => {
    const { mount } = await loadModules();
    const { pubkey, dispose } = mount();
    expect(pubkey()).toBeUndefined();
    const getPublicKey = vi.fn(async () => bob.pubkey);
    window.nostr = { getPublicKey } as unknown as Window['nostr'];
    await vi.advanceTimersByTimeAsync(1000);
    expect(pubkey()).toBe(bob.pubkey);
    expect(getPublicKey).toHaveBeenCalledTimes(1);
    dispose();
  });

  it('takes the public key from the local signer and leaves the extension alone', async () => {
    const { store, mount } = await loadModules();
    const getPublicKey = vi.fn(async () => bob.pubkey);
    window.nostr = { getPublicKey } as unknown as Window['nostr'];
    await store.loginWithSecretKey(alice.nsec);
    const { pubkey, dispose } = mount();
    expect(pubkey()).toBe(alice.pubkey);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(getPublicKey).not.toHaveBeenCalled();

    FakeSignerWorker.latest().crash();
    expect(pubkey()).toBeUndefined();
    dispose();
  });
});
