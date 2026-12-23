import { describe, expect, it } from 'vitest';

import { addressTargetOf } from '@/fork/embed/addressTarget';

const pubkey = 'a'.repeat(64);

describe('addressTargetOf', () => {
  it('reads kind 0 as a profile, whatever the identifier is', () => {
    expect(addressTargetOf({ kind: 0, pubkey, identifier: '' })).toEqual({
      type: 'Profile',
      pubkey,
    });
    expect(addressTargetOf({ kind: 0, pubkey, identifier: 'ignored' })).toEqual({
      type: 'Profile',
      pubkey,
    });
  });

  it.each([3, 10000, 10002, 19999])('reads kind %i as replaceable', (kind) => {
    expect(addressTargetOf({ kind, pubkey, identifier: 'ignored' })).toEqual({
      type: 'Replaceable',
      kind,
      author: pubkey,
    });
  });

  it.each([30000, 30023, 39999])('reads kind %i as addressable', (kind) => {
    expect(addressTargetOf({ kind, pubkey, identifier: 'article' })).toEqual({
      type: 'Addressable',
      kind,
      author: pubkey,
      identifier: 'article',
    });
  });

  it('keeps an empty identifier of an addressable kind', () => {
    expect(addressTargetOf({ kind: 30023, pubkey, identifier: '' })).toEqual({
      type: 'Addressable',
      kind: 30023,
      author: pubkey,
      identifier: '',
    });
  });

  it.each([1, 6, 42, 9999, 20000, 29999, 40000, -1, 1.5, Number.NaN])(
    'does not take kind %d as an address',
    (kind) => {
      expect(addressTargetOf({ kind, pubkey, identifier: '' })).toEqual({ type: 'Unknown' });
    },
  );
});
