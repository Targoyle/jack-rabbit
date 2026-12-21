/**
 * nostr-tools の decode を、壊れた TLV でも必ず終わるようにしたもの。
 *
 * nostr-tools 2.10.1 の parseTLV は、TLV の末尾に 1 バイトだけ余ると無限ループする。
 * チェックサムの正しい文字列でも起きるので、投稿 1 件で、それを表示した全員のタブが固まる。
 * 他人が書いた文字列は、nostr-tools の decode に直接渡さず、必ずこの関数を通す。
 *
 * nostr-tools を、parseTLV が修正されたバージョン（2.26.1 で確認）に上げたら、このファイルは要らなくなる。
 */
import { bech32 } from 'bech32';
import { Bech32MaxSize, decode, type DecodeResult } from 'nostr-tools/nip19';

const tlvPrefixRegex = /^(?:nprofile|nevent|naddr)1/i;

/** 種別と長さの 2 バイトがそろわない項目があれば例外を投げる。値の不足は decode が検査する。 */
const assertTlvHeaders = (data: ArrayLike<number>): void => {
  let pos = 0;
  while (pos < data.length) {
    if (data.length - pos < 2) throw new Error('not enough data to read TLV');
    pos += 2 + data[pos + 1];
  }
};

const decodeNip19 = (nip19: string): DecodeResult => {
  if (tlvPrefixRegex.test(nip19)) {
    // bech32 として読めない場合もここで例外になるので、検査していない TLV が decode に届くことはない。
    const { words } = bech32.decode(nip19, Bech32MaxSize);
    assertTlvHeaders(bech32.fromWords(words));
  }
  return decode(nip19);
};

export default decodeNip19;
