import { decode } from 'nostr-tools/nip19';
import { describe, expect, it } from 'vitest';

import decodeNip19 from '@/nostr/decodeNip19';
import {
  encodeTlv,
  malformedTlvs,
  runWithTimeLimit,
  tlvPrefixes,
  validTlvs,
} from '@/nostr/nip19TestHelpers';

const npub = 'npub1srf6g8v2qpnecqg9l2kzehmkg0ym5f5rtnlsj6lhl8r6pmhger7q5mtt3q';

const outcome = (fn: () => unknown): unknown => {
  try {
    return { value: fn() };
  } catch {
    return 'thrown';
  }
};

describe('decodeNip19', () => {
  it.each([npub, ...tlvPrefixes.map((prefix) => encodeTlv(prefix, [...validTlvs[prefix]]))])(
    'should return the same result as nostr-tools (%s)',
    (bech32) => {
      expect(decodeNip19(bech32)).toEqual(decode(bech32));
      expect(decodeNip19(bech32.toUpperCase())).toEqual(decode(bech32));
    },
  );

  it.each(malformedTlvs)('should throw without looping ($name)', ({ bech32 }) => {
    expect(() => runWithTimeLimit(() => decodeNip19(bech32))).toThrow(
      /^(?:not enough data to read|missing TLV 0)/,
    );
  });

  it.each(tlvPrefixes)('should finish wherever the data of %s is cut off', (prefix) => {
    const bytes = [...validTlvs[prefix], 1, 3, 0x77, 0x73, 0x73];
    for (let length = 0; length <= bytes.length; length += 1) {
      const bech32 = encodeTlv(prefix, bytes.slice(0, length));
      const actual = runWithTimeLimit(() => outcome(() => decodeNip19(bech32)));

      let reference: unknown;
      try {
        reference = runWithTimeLimit(() => outcome(() => decode(bech32)), 50);
      } catch {
        // nostr-tools が無限ループする入力。例外になるのが正しい。
        reference = 'thrown';
      }
      expect(actual, `${length} bytes`).toEqual(reference);
    }
  });

  it.each(['nprofile1', 'nprofile1qqqqqq', 'nevent1qqqqqqqqqqqq', 'npub1namazu', ''])(
    'should throw for a broken bech32 string (%j)',
    (bech32) => {
      expect(() => decodeNip19(bech32)).toThrow();
    },
  );
});
