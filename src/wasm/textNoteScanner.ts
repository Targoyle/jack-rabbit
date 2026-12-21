/**
 * 投稿本文の走査を wasm で行う。
 *
 * 区間の判定と bech32 の検証・復号は crates/core の text_note / bech32 が行い、
 * ここでは結果を parseTextNote と同じ形のノード列に戻す。
 * wasm が読み込めていない場合や、単独サロゲートを含む文字列では undefined を返し、
 * 呼び出し側は JavaScript の実装を使う。
 */
import { type DecodeResult } from 'nostr-tools/nip19';

import decodeNip19 from '@/nostr/decodeNip19';
import { disableCore, peekCore } from '@/wasm/core';

import type { ParsedTextNote, ParsedTextNoteNode } from '@/nostr/parseTextNote';
import type { CoreModule } from '@/wasm/loader';

const NodeUrl = 1;
const NodeTagReference = 2;
const NodeBech32 = 3;
const NodeHashTag = 4;
const NodeCustomEmoji = 5;
const NodeInvalidMention = 6;

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder();

const hasLoneSurrogate = (text: string): boolean => {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
};

const bytesToHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

type TlvEntries = Map<number, Uint8Array[]>;

const parseTlv = (data: Uint8Array): TlvEntries => {
  const result: TlvEntries = new Map();
  let rest = data;
  while (rest.length > 0) {
    // wasm 側で検査済みのはずだが、1 バイトだけ余ると rest が縮まず無限ループするので、ここでも止める。
    if (rest.length < 2) throw new Error('not enough data to read TLV');
    const t = rest[0];
    const l = rest[1];
    const v = rest.slice(2, 2 + l);
    rest = rest.slice(2 + l);
    const entries = result.get(t) ?? [];
    entries.push(v);
    result.set(t, entries);
  }
  return result;
};

/** crates/core が復号したバイト列から、nostr-tools の decode と同じ形を作る。 */
const toDecodeResult = (typeCode: number, data: Uint8Array): DecodeResult => {
  switch (typeCode) {
    case 0:
      return { type: 'npub', data: bytesToHex(data) };
    case 1:
      return { type: 'note', data: bytesToHex(data) };
    case 2: {
      const tlv = parseTlv(data);
      return {
        type: 'nprofile',
        data: {
          pubkey: bytesToHex(tlv.get(0)?.[0] ?? new Uint8Array()),
          relays: (tlv.get(1) ?? []).map((d) => utf8Decoder.decode(d)),
        },
      };
    }
    case 3: {
      const tlv = parseTlv(data);
      const author = tlv.get(2)?.[0];
      const kind = tlv.get(3)?.[0];
      return {
        type: 'nevent',
        data: {
          id: bytesToHex(tlv.get(0)?.[0] ?? new Uint8Array()),
          relays: (tlv.get(1) ?? []).map((d) => utf8Decoder.decode(d)),
          author: author != null ? bytesToHex(author) : undefined,
          kind: kind != null ? parseInt(bytesToHex(kind), 16) : undefined,
        },
      };
    }
    default: {
      const tlv = parseTlv(data);
      return {
        type: 'naddr',
        data: {
          identifier: utf8Decoder.decode(tlv.get(0)?.[0] ?? new Uint8Array()),
          pubkey: bytesToHex(tlv.get(2)?.[0] ?? new Uint8Array()),
          kind: parseInt(bytesToHex(tlv.get(3)?.[0] ?? new Uint8Array()), 16),
          relays: (tlv.get(1) ?? []).map((d) => utf8Decoder.decode(d)),
        },
      };
    }
  }
};

const unpackBytes = (words: Uint32Array, offset: number, length: number): Uint8Array => {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) {
    out[i] = (words[offset + Math.floor(i / 4)] >> (8 * (i % 4))) & 0xff;
  }
  return out;
};

/** 走査結果の語列を、1 件分のノード列に戻す。 */
const toParsedTextNote = (
  text: string,
  words: Uint32Array,
  offset: number,
): { parsed: ParsedTextNote; nextOffset: number } => {
  const count = words[offset];
  let i = offset + 1;
  let pos = 0;
  const result: ParsedTextNote = [];

  const pushPlainText = (index: number) => {
    if (index > pos) {
      const content = text.slice(pos, index);
      const lastNode = result[result.length - 1];
      if (lastNode?.type === 'PlainText') {
        lastNode.content += content;
      } else {
        result.push({ type: 'PlainText', content });
      }
      pos = index;
    }
  };

  for (let n = 0; n < count; n += 1) {
    const type = words[i];
    const start = words[i + 1];
    const end = words[i + 2];
    const extraLength = words[i + 3];
    const extra = i + 4;
    i = extra + extraLength;
    const content = text.slice(start, end);

    let node: ParsedTextNoteNode | undefined;
    switch (type) {
      case NodeUrl:
        node = { type: 'URL', content };
        break;
      case NodeTagReference:
        node = {
          type: 'TagReference',
          tagIndex: parseInt(content.slice(2, -1), 10),
          content,
        };
        break;
      case NodeHashTag:
        node = { type: 'HashTag', content, tagName: content.slice(1) };
        break;
      case NodeCustomEmoji:
        node = { type: 'CustomEmoji', content, shortcode: content.slice(1, -1) };
        break;
      case NodeBech32: {
        const typeCode = words[extra];
        const isNIP19 = words[extra + 1] !== 0;
        const dataLength = words[extra + 2];
        const data = unpackBytes(words, extra + 3, dataLength);
        node = {
          type: 'Bech32Entity',
          content,
          data: toDecodeResult(typeCode, data),
          isNIP19,
        };
        break;
      }
      case NodeInvalidMention: {
        // 警告の内容を JavaScript の実装とそろえるため、失敗した入力だけ decode し直す。
        const bech32 = content.toLowerCase().startsWith('nostr:') ? content.slice(6) : content;
        try {
          decodeNip19(bech32);
          throw new Error('Invalid ID');
        } catch (e) {
          console.warn(`ignored invalid bech32 entity: ${content}`, e);
        }
        pushPlainText(end);
        pos = end;
        break;
      }
      default:
        break;
    }
    if (node != null) {
      pushPlainText(start);
      result.push(node);
      pos = end;
    }
  }
  pushPlainText(text.length);
  return { parsed: result, nextOffset: i };
};

/** 複数件の本文をまとめて走査する。wasm が使えない場合は undefined を返す。 */
export const parseTextNotesWithCore = (
  core: CoreModule,
  texts: string[],
): ParsedTextNote[] | undefined => {
  if (texts.some(hasLoneSurrogate)) return undefined;
  const encoded = texts.map((text) => utf8Encoder.encode(text));
  const lengths = new Uint32Array(encoded.map((bytes) => bytes.length));
  const data = new Uint8Array(lengths.reduce((acc, len) => acc + len, 0));
  let offset = 0;
  encoded.forEach((bytes) => {
    data.set(bytes, offset);
    offset += bytes.length;
  });
  const words = core.scanTextNotes(data, lengths);
  const results: ParsedTextNote[] = [];
  let wordOffset = 1;
  texts.forEach((text) => {
    const { parsed, nextOffset } = toParsedTextNote(text, words, wordOffset);
    results.push(parsed);
    wordOffset = nextOffset;
  });
  return results;
};

/**
 * 読み込み済みの wasm で 1 件の本文を走査する。
 * まだ読み込めていない場合は読み込みを始めて undefined を返す。
 */
export const tryParseTextNoteWasm = (text: string): ParsedTextNote | undefined => {
  const loaded = peekCore();
  if (loaded == null) return undefined;
  try {
    return parseTextNotesWithCore(loaded.core, [text])?.[0];
  } catch (err) {
    // wasm が trap した場合など。この本文も以後の本文も、JavaScript の実装で解析する。
    disableCore(err);
    return undefined;
  }
};
