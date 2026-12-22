import { JSDOM } from 'jsdom';
import { unpackEventFromToken, validateToken } from 'nostr-tools/nip98';
import { finalizeEvent, type EventTemplate, type UnsignedEvent } from 'nostr-tools/pure';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeSignerWorker } from '@/nostr/signer/fakeSignerWorker';
import { alice, bob } from '@/nostr/signer/signerTestKeys';

vi.mock('@/nostr/usePool', () => ({ default: () => () => ({}) }));

vi.stubGlobal('window', new JSDOM('', { url: 'https://example.com/' }).window);
vi.stubGlobal('Worker', FakeSignerWorker);

const { loginWithExtension, loginWithSecretKey } = await import('@/nostr/signer/signerStore');
const { decrypt, encrypt, signEvent } = await import('@/nostr/useCommands');
const { getAuthorizationHeader } = await import('@/utils/imageUpload');

const event: UnsignedEvent = {
  pubkey: alice.pubkey,
  created_at: 1_700_000_000,
  kind: 1,
  tags: [],
  content: 'hello',
};

const uploadUrl = 'https://example.com/upload';

const installExtension = (sign: (ev: EventTemplate) => unknown) => {
  const nip04 = { encrypt: vi.fn(async () => 'encrypted'), decrypt: vi.fn(async () => 'plain') };
  const signSpy = vi.fn(async (ev: EventTemplate) => sign(ev));
  window.nostr = { signEvent: signSpy, nip04 } as unknown as Window['nostr'];
  return { signSpy, nip04 };
};

// The clone drops the mark with which nostr-tools skips the verification.
const signAsAlice = ({ kind, created_at, tags, content }: EventTemplate) =>
  structuredClone(finalizeEvent({ kind, created_at, tags, content }, alice.bytes));

afterEach(() => {
  delete window.nostr;
  vi.restoreAllMocks();
});

describe('commands with the extension', () => {
  beforeEach(() => {
    loginWithExtension();
  });

  it('signs, encrypts, and decrypts through window.nostr', async () => {
    const { signSpy, nip04 } = installExtension(signAsAlice);
    const signed = await signEvent(event);
    expect(signed).toMatchObject(event);
    expect(signSpy).toHaveBeenCalledWith({ ...event, id: signed.id });
    expect(await encrypt(bob.pubkey, 'x')).toBe('encrypted');
    expect(await decrypt(bob.pubkey, 'y')).toBe('plain');
    expect(nip04.encrypt).toHaveBeenCalledWith(bob.pubkey, 'x');
    expect(nip04.decrypt).toHaveBeenCalledWith(bob.pubkey, 'y');
  });

  it('rejects an event that the extension changed or signed wrongly', async () => {
    installExtension((ev) => signAsAlice({ ...ev, content: 'changed' }));
    await expect(signEvent(event)).rejects.toThrow('nostr.signEvent returned invalid data');
    installExtension((ev) => ({ ...signAsAlice(ev), sig: '00'.repeat(64) }));
    await expect(signEvent(event)).rejects.toThrow('nostr.signEvent returned invalid data');
  });

  it('fails without an extension', async () => {
    await expect(signEvent(event)).rejects.toThrow('NIP-07 implementation not found');
    await expect(encrypt(bob.pubkey, 'x')).rejects.toThrow('NIP-07 implementation not found');
    await expect(decrypt(bob.pubkey, 'x')).rejects.toThrow('NIP-07 implementation not found');
    await expect(getAuthorizationHeader(uploadUrl)).rejects.toThrow(
      'NIP-07 implementation not found',
    );
  });

  it('authorizes uploads', async () => {
    const { signSpy } = installExtension(signAsAlice);
    const token = await getAuthorizationHeader(uploadUrl);
    expect(await validateToken(token, uploadUrl, 'post')).toBe(true);
    expect(signSpy).toHaveBeenCalledTimes(1);
  });
});

describe('commands with the local signer', () => {
  beforeEach(async () => {
    await loginWithSecretKey(alice.nsec);
  });

  it('signs, encrypts, and decrypts without window.nostr', async () => {
    const { signSpy, nip04 } = installExtension(signAsAlice);
    expect(await signEvent(event)).toMatchObject(event);
    const encrypted = await encrypt(bob.pubkey, 'x');
    expect(await decrypt(bob.pubkey, encrypted)).toBe('x');
    expect(signSpy).not.toHaveBeenCalled();
    expect(nip04.encrypt).not.toHaveBeenCalled();
    expect(nip04.decrypt).not.toHaveBeenCalled();
  });

  it('checks what the signer worker returns', async () => {
    const worker = FakeSignerWorker.latest();
    vi.spyOn(worker.backend, 'signEvent').mockReturnValue('00'.repeat(64));
    await expect(signEvent(event)).rejects.toThrow('nostr.signEvent returned invalid data');
  });

  it('refuses to sign for another account', async () => {
    await expect(signEvent({ ...event, pubkey: bob.pubkey })).rejects.toMatchObject({
      code: 'pubkey-mismatch',
    });
  });

  it('authorizes uploads', async () => {
    const token = await getAuthorizationHeader(uploadUrl);
    expect(await validateToken(token, uploadUrl, 'post')).toBe(true);
    expect((await unpackEventFromToken(token)).pubkey).toBe(alice.pubkey);
  });
});
