import { describe, expect, it } from 'vitest';

import { redact, removeSecretKeys, sanitizeRelayUrl, truncate } from '@/fork/feedback/redact';

const HEX = '0123456789abcdef'.repeat(4);
const NPUB = `npub1${'q'.repeat(58)}`;
// Built from parts, so that the pre-commit secret check does not match this file.
const SECRET = ['nsec', '1', 'q'.repeat(58)].join('');

describe('redact', () => {
  it.each([
    [`bad key ${NPUB}`, 'bad key <nostr-id>'],
    [`bad key nostr:${SECRET}`, 'bad key nostr:<nostr-id>'],
    [`event ${HEX} is invalid`, 'event <hex> is invalid'],
    ['pay someone@wallet.example now', 'pay <address> now'],
    [`cannot decrypt ${'Ab+9'.repeat(20)}==`, 'cannot decrypt <long>'],
    [
      'fetch wss://user:pass@relay.example/x?token=1#frag failed',
      'fetch wss://relay.example/x failed',
    ],
    [`at f (https://app.example/a.js?v=1:10:20)`, 'at f (https://app.example/a.js:10:20)'],
    [`see https://app.example/${NPUB}?q=secret`, 'see https://app.example/<nostr-id>'],
  ])('redacts %s', (input, expected) => {
    expect(redact(input)).toBe(expected);
  });

  it('drops everything a parser quoted', () => {
    const message = `SyntaxError: Unexpected token 'x', "{"content":"see you"" is not valid JSON`;
    expect(redact(message)).toBe(
      `SyntaxError: Unexpected token 'x', "<redacted>" is not valid JSON`,
    );
    expect(redact('broken "half a quo')).toBe('broken "<redacted>"');
  });

  it('keeps ordinary messages', () => {
    const message = "TypeError: Cannot read properties of undefined (reading 'content')";
    expect(redact(message)).toBe(message);
  });

  it('cuts a huge input without leaving half an identifier', () => {
    const input = `${'word '.repeat(798)}${HEX} tail`;
    const output = redact(input);
    expect(output.endsWith('word <cut>')).toBe(true);
    expect(output).not.toContain(HEX.slice(0, 8));
    expect(redact('a'.repeat(100_000))).toBe('<cut>');
  });
});

describe('removeSecretKeys', () => {
  it('removes secret keys and nothing else', () => {
    expect(removeSecretKeys(`${SECRET} ${NPUB} ${HEX}`)).toBe(
      `<secret key removed> ${NPUB} ${HEX}`,
    );
  });
});

describe('sanitizeRelayUrl', () => {
  it.each([
    ['wss://relay.example/', 'wss://relay.example/'],
    ['wss://relay.example:8443/inbox', 'wss://relay.example:8443/inbox'],
    [`wss://relay.example/${NPUB}?broadcast=true`, 'wss://relay.example/<redacted>?<redacted>'],
    ['wss://user:pass@relay.example/#a', 'wss://relay.example/'],
    [`wss://${NPUB}.relay.example/`, 'wss://<nostr-id>.relay.example/'],
    ['not a url', '<unreadable URL>'],
  ])('sanitizes %s', (input, expected) => {
    expect(sanitizeRelayUrl(input)).toBe(expected);
  });
});

describe('truncate', () => {
  it('does not split a surrogate pair', () => {
    expect(truncate('ab😀', 3)).toBe('ab');
    expect(truncate('ab😀', 4)).toBe('ab😀');
  });
});
