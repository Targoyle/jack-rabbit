/** decodeNip19 と投稿本文の解析のテストで使う補助関数。 */
import vm from 'vm';

import { encodeBytes } from 'nostr-tools/nip19';

/**
 * 同期処理を制限時間つきで実行する。時間を超えたら処理を打ち切って例外を投げる。
 *
 * 無限ループはイベントループを止めるので、vitest の testTimeout では打ち切れない。
 * vm の timeout は V8 の実行そのものを止めるため、呼び出し先の try/catch にも捕まらない。
 */
export const runWithTimeLimit = <T>(fn: () => T, timeout = 500): T =>
  vm.runInNewContext('fn()', { fn }, { timeout }) as T;

const id = new Array<number>(32).fill(0xaa);
const kind = [0, 0, 0x75, 0x30];
const tlv = (type: number, value: number[]): number[] => [type, value.length, ...value];

/** 正しい TLV の列。 */
export const validTlvs = {
  nprofile: tlv(0, id),
  nevent: [...tlv(0, id), ...tlv(2, id), ...tlv(3, kind)],
  naddr: [...tlv(0, [0x61]), ...tlv(2, id), ...tlv(3, kind)],
} as const satisfies Record<string, number[]>;

export type TlvPrefix = keyof typeof validTlvs;
export const tlvPrefixes = Object.keys(validTlvs) as TlvPrefix[];

/** チェックサムの正しい bech32 文字列を作る。TLV の中身は検査しない。 */
export const encodeTlv = (prefix: TlvPrefix, bytes: number[]): string =>
  encodeBytes(prefix, new Uint8Array(bytes));

/** チェックサムは正しいが、TLV が途中で終わっている文字列。 */
export const malformedTlvs: { name: string; bech32: string }[] = tlvPrefixes.flatMap((prefix) => {
  const valid = validTlvs[prefix];
  return [
    { name: `${prefix}: 1 leftover byte`, bech32: encodeTlv(prefix, [...valid, 1]) },
    { name: `${prefix}: only 1 byte`, bech32: encodeTlv(prefix, [0]) },
    { name: `${prefix}: truncated value`, bech32: encodeTlv(prefix, [...valid, 1, 5, 0x77]) },
    { name: `${prefix}: length without value`, bech32: encodeTlv(prefix, [...valid, 1, 255]) },
    { name: `${prefix}: empty`, bech32: encodeTlv(prefix, []) },
  ];
});
