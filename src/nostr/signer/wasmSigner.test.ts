import { bech32 } from 'bech32';
import { getEventHash, verifyEvent, type UnsignedEvent } from 'nostr-tools/pure';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createJavaScriptBackend,
  createWasmBackend,
  type SignerBackend,
} from '@/nostr/signer/signerBackend';
import { alice, asciiBytes, bob } from '@/nostr/signer/signerTestKeys';
import { hasBuiltSigner, instantiateBuiltSigner } from '@/wasm/builtSigner';

const CURVE_ORDER = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

const texts = [
  '',
  'a',
  '0123456789abcdef',
  'こんにちは 🐰',
  '\ufeffstarts with a BOM',
  'lone surrogate \ud800 here',
  'x'.repeat(10_000),
];

const eventOf = (pubkey: string, content: string): UnsignedEvent => ({
  pubkey,
  created_at: 1_700_000_000,
  kind: 1,
  tags: [
    ['p', bob.pubkey],
    ['t', '日本語'],
  ],
  content,
});

/** Makes both implementations draw the same "random" bytes: aux values and IVs. */
const pinRandomness = (byte: number) =>
  vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((array) => {
    if (!(array instanceof Uint8Array)) throw new Error('unexpected random request');
    return array.fill(byte);
  });

const nsecOf = (bytes: number[] | Uint8Array, prefix = 'nsec') =>
  bech32.encode(prefix, bech32.toWords(bytes), 5000);

/** A valid checksum over data whose last character carries bits that belong to no byte. */
const nsecWithPaddingBits = (bytes: number[] | Uint8Array) => {
  const words = bech32.toWords(bytes);
  words[words.length - 1] |= 1;
  return bech32.encode('nsec', words, 5000);
};

const withLastCharacterChanged = (text: string) =>
  text.slice(0, -1) + (text.endsWith('q') ? 'p' : 'q');

describe.skipIf(!hasBuiltSigner)('signer (built wasm module)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const createBackends = async () => {
    const { signer, memory } = await instantiateBuiltSigner();
    return { signer, memory, wasm: createWasmBackend(signer), js: createJavaScriptBackend() };
  };

  const loginBoth = (backends: SignerBackend[], secret: string) => {
    const [first, ...rest] = backends.map((backend) => backend.login(asciiBytes(secret)));
    rest.forEach((result) => expect(result).toBe(first));
    return first;
  };

  it('accepts and rejects the same secret keys', async () => {
    const { wasm, js } = await createBackends();
    const backends = [wasm, js];

    expect(loginBoth(backends, alice.hex)).toBe(alice.pubkey);
    expect(loginBoth(backends, alice.nsec)).toBe(alice.pubkey);
    expect(loginBoth(backends, alice.nsec.toUpperCase())).toBe(alice.pubkey);
    expect(loginBoth(backends, 'Ab'.repeat(32))).toMatch(/^[0-9a-f]{64}$/);
    expect(loginBoth(backends, (CURVE_ORDER - 1n).toString(16))).toMatch(/^[0-9a-f]{64}$/);

    [
      '',
      '00'.repeat(32),
      CURVE_ORDER.toString(16),
      'ff'.repeat(32),
      '11'.repeat(31),
      '11'.repeat(33),
      `${'11'.repeat(31)}zz`,
      ` ${alice.hex}`,
      `0x${alice.hex}`,
      `N${alice.nsec.slice(1)}`,
      alice.nsec.slice(0, -1),
      withLastCharacterChanged(alice.nsec),
      nsecOf(alice.bytes, 'npub'),
      nsecOf(alice.bytes.slice(1)),
      nsecOf([...alice.bytes, 1]),
      nsecOf(new Uint8Array(32)),
      nsecWithPaddingBits(alice.bytes),
    ].forEach((secret, index) => {
      expect(loginBoth(backends, secret), `invalid key #${index}`).toBeUndefined();
    });
  });

  it('gives the same signature for the same event and aux', async () => {
    const { wasm, js } = await createBackends();
    // Several keys, so that both an even and an odd y coordinate are covered.
    [0x11, 0x22, 0x33, 0x44, 0x55, 0x66].forEach((byte) => {
      const pubkey = loginBoth([wasm, js], byte.toString(16).repeat(32));
      if (pubkey == null) throw new Error('login failed');

      texts.forEach((text, index) => {
        const event = eventOf(pubkey, text);
        const id = getEventHash(event);
        const random = pinRandomness(index * 37);
        const signature = wasm.signEvent(event, id);
        expect(random).toHaveBeenCalledTimes(1);
        expect(js.signEvent(event, id)).toBe(signature);
        expect(random).toHaveBeenCalledTimes(2);
        random.mockRestore();
        expect(verifyEvent({ ...event, id, sig: signature ?? '' })).toBe(true);
      });
    });
  });

  it('encrypts and decrypts NIP-04 like nostr-tools', async () => {
    const { wasm, js } = await createBackends();
    const peer = createJavaScriptBackend();
    loginBoth([wasm, js], alice.nsec);
    peer.login(asciiBytes(bob.nsec));

    for (const [index, text] of texts.entries()) {
      const random = pinRandomness(index);
      const fromWasm = await wasm.nip04Encrypt(bob.pubkey, text);
      const fromJs = await js.nip04Encrypt(bob.pubkey, text);
      random.mockRestore();
      expect(fromWasm).toBe(fromJs);

      const decrypted = await peer.nip04Decrypt(alice.pubkey, fromWasm ?? '');
      expect(decrypted).toBe(new TextDecoder().decode(new TextEncoder().encode(text)));

      const reply = (await peer.nip04Encrypt(alice.pubkey, text)) ?? '';
      expect(await wasm.nip04Decrypt(bob.pubkey, reply)).toBe(decrypted);
      expect(await js.nip04Decrypt(bob.pubkey, reply)).toBe(decrypted);
    }
  });

  it('treats malformed NIP-04 input like nostr-tools', async () => {
    const { wasm, js } = await createBackends();
    loginBoth([wasm, js], alice.nsec);
    const payload = (await js.nip04Encrypt(bob.pubkey, 'hello')) ?? '';
    const [ciphertext, iv] = payload.split('?iv=');
    const random = pinRandomness(7);
    const twoBlocks = (await js.nip04Encrypt(bob.pubkey, 'x'.repeat(20))) ?? '';
    random.mockRestore();

    const payloads = [
      payload,
      `${payload}?iv=ignored`,
      // Garbles the first block only, so the text is not valid UTF-8 but the padding is.
      twoBlocks.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')),
      '',
      ciphertext,
      `?iv=${iv}`,
      `${ciphertext}?iv=`,
      `${ciphertext}?iv=AAAA`,
      `${ciphertext}&iv=${iv}`,
      `AAAA?iv=${iv}`,
      `*${ciphertext.slice(1)}?iv=${iv}`,
      ` ${ciphertext}?iv=${iv}`,
      `${ciphertext}\n?iv=${iv}`,
      `${ciphertext.replace(/=+$/, '')}?iv=${iv}`,
      `${ciphertext}=?iv=${iv}`,
      `${ciphertext}====?iv=${iv}`,
      `${ciphertext.replace(/.==$/, (tail) => (tail[0] === 'B' ? 'C==' : 'B=='))}?iv=${iv}`,
    ];
    const results: (string | undefined)[] = [];
    for (const [index, input] of payloads.entries()) {
      const expected = await js.nip04Decrypt(bob.pubkey, input);
      expect(await wasm.nip04Decrypt(bob.pubkey, input), `payload #${index}`).toBe(expected);
      results.push(expected);
    }
    expect(results.slice(0, 2)).toEqual(['hello', 'hello']);
    expect(results[2]).toContain('\ufffd');
    expect(results.slice(3)).toEqual(payloads.slice(3).map(() => undefined));

    // Not the x coordinate of any point.
    const notAPoint = 'f'.repeat(64);
    expect(await js.nip04Encrypt(notAPoint, 'a')).toBeUndefined();
    expect(await wasm.nip04Encrypt(notAPoint, 'a')).toBeUndefined();
    expect(await js.nip04Decrypt(notAPoint, payload)).toBeUndefined();
    expect(await wasm.nip04Decrypt(notAPoint, payload)).toBeUndefined();
  });

  it('does nothing without a session', async () => {
    const { signer, wasm, js } = await createBackends();
    const event = eventOf(alice.pubkey, 'hello');
    const id = getEventHash(event);
    for (const backend of [wasm, js]) {
      backend.login(asciiBytes(alice.nsec));
      expect(backend.signEvent(event, id)).toBeDefined();
      backend.logout();
      backend.logout();
      expect(backend.signEvent(event, id)).toBeUndefined();
      expect(await backend.nip04Encrypt(bob.pubkey, 'a')).toBeUndefined();
      expect(await backend.nip04Decrypt(bob.pubkey, 'a?iv=b')).toBeUndefined();
    }
    expect(signer.signerPublicKey()).toBeUndefined();
  });

  it('wipes the bytes it was given', async () => {
    const { wasm, js } = await createBackends();
    [wasm, js].forEach((backend) => {
      [alice.nsec, alice.hex, 'not a key'].forEach((text) => {
        const secret = asciiBytes(text);
        backend.login(secret);
        expect(secret.every((b) => b === 0)).toBe(true);
      });
    });
  });

  /**
   * Looks for secrets in the whole linear memory of the wasm instance. The
   * libraries leave copies on the stack (see crates/signer/src/session.rs), so
   * this is what shows that the wipe there covers them.
   */
  it('leaves no secret in memory', async () => {
    const { signer, memory, wasm } = await createBackends();

    const toBytes = (value: bigint) =>
      Uint8Array.from(Buffer.from(value.toString(16).padStart(64, '0'), 'hex'));
    const toNumber = (bytes: Uint8Array) => BigInt(`0x${Buffer.from(bytes).toString('hex')}`);

    // A key without repeated bytes, so that a partial copy is recognizable too.
    const secret = Uint8Array.from({ length: 32 }, (_, i) => (i * 73 + 41) & 0xff);
    const scalar = toNumber(secret);
    const nsec = nsecOf(secret);

    /** How often any 16-byte half of a value appears, in either byte order. */
    const count = (value: Uint8Array): number => {
      const haystack = Buffer.from(memory.buffer);
      const reversed = value.slice().reverse();
      return [value, reversed]
        .flatMap((bytes) => [bytes.slice(0, 16), bytes.slice(-16)])
        .reduce((sum, needle) => {
          let found = 0;
          for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + 1)) {
            found += 1;
          }
          return sum + found;
        }, 0);
    };
    const words32 = Uint8Array.from(bech32.decode(nsec).words.flatMap((word) => [word, 0, 0, 0]));

    // A key that is rejected only after it was decoded must not stay either.
    expect(wasm.login(asciiBytes(nsecWithPaddingBits(secret)))).toBeUndefined();
    expect(count(secret)).toBe(0);

    const pubkey = wasm.login(asciiBytes(nsec));
    if (pubkey == null) throw new Error('login failed');

    // The session holds the key itself or its negation (BIP-340 needs an even
    // y coordinate). Finding exactly that shows that the search works.
    const countKey = () => count(secret) + count(toBytes(CURVE_ORDER - scalar));
    expect(countKey()).toBe(2);
    expect(count(asciiBytes(nsec))).toBe(0);
    expect(count(words32)).toBe(0);

    const event = eventOf(pubkey, 'hello');
    const id = getEventHash(event);
    const signature = Buffer.from(wasm.signEvent(event, id) ?? '', 'hex');
    expect(countKey()).toBe(2);

    // s = k + e * d, so the nonce can be computed from the signature and the key.
    const tag = new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode('BIP0340/challenge')),
    );
    const challenge = await crypto.subtle.digest(
      'SHA-256',
      Buffer.concat([
        tag,
        tag,
        signature.subarray(0, 32),
        Buffer.from(pubkey, 'hex'),
        Buffer.from(id, 'hex'),
      ]),
    );
    const mod = (value: bigint) => ((value % CURVE_ORDER) + CURVE_ORDER) % CURVE_ORDER;
    const e = toNumber(new Uint8Array(challenge));
    const s = toNumber(signature.subarray(32));
    [scalar, CURVE_ORDER - scalar].forEach((d) => {
      const nonce = mod(s - e * d);
      expect(count(toBytes(nonce))).toBe(0);
      expect(count(toBytes(CURVE_ORDER - nonce))).toBe(0);
    });

    const sharedSecret = await nip04SharedSecret(secret, bob.pubkey);
    const payload = (await wasm.nip04Encrypt(bob.pubkey, 'hello')) ?? '';
    expect(count(sharedSecret)).toBe(0);
    expect(await wasm.nip04Decrypt(bob.pubkey, payload)).toBe('hello');
    expect(count(sharedSecret)).toBe(0);
    expect(countKey()).toBe(2);

    // A new login replaces the key, and a logout removes it.
    wasm.login(asciiBytes(bob.nsec));
    expect(countKey()).toBe(0);
    wasm.login(asciiBytes(Buffer.from(secret).toString('hex')));
    expect(count(asciiBytes(Buffer.from(secret).toString('hex')))).toBe(0);
    expect(countKey()).toBe(2);
    signer.signerLogout();
    expect(countKey()).toBe(0);
  });
});

/** The AES key of NIP-04, computed without the code under test. */
async function nip04SharedSecret(secret: Uint8Array, pubkey: string): Promise<Uint8Array> {
  const { createECDH } = await import('crypto');
  const ecdh = createECDH('secp256k1');
  ecdh.setPrivateKey(secret);
  return new Uint8Array(ecdh.computeSecret(Buffer.from(`02${pubkey}`, 'hex')));
}
