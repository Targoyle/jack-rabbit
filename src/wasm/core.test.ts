import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

import { describe, expect, it, vi } from 'vitest';

import { malformedTlvs, runWithTimeLimit } from '@/nostr/nip19TestHelpers';
import parseTextNote from '@/nostr/parseTextNote';
import { detectCapabilities } from '@/wasm/capabilities';
import { availableTiers, instantiateCore, type WasmManifest } from '@/wasm/loader';
import { parseTextNotesWithCore } from '@/wasm/textNoteScanner';
import { isTierSupported, type WasmTier } from '@/wasm/tiers';

// wasm は node scripts/buildWasm.mjs で作る。未ビルドならこのファイルのテストは飛ばす。
const wasmDir = path.resolve(import.meta.dirname, '../../public/wasm');
const manifestPath = path.join(wasmDir, 'manifest.json');
const manifest: WasmManifest | undefined = fs.existsSync(manifestPath)
  ? (JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as WasmManifest)
  : undefined;

const sampleTexts = [
  '',
  'plain text only',
  'this is url\nhttps://github.com/syusui-s/rabbit/#readme #rabbit',
  'This is Japanese domain: https://xn--p8j9a0d9c9a.xn--q9jyb4c/',
  'https://i.gyazo.com/8f177b9953fdb9513ad00d0743d9c608.png\nhttps://i.gyazo.com/346ad7260f6a999720c2d13317ff795f.jpg',
  'this is my page\nhttps://example.com/abc+def?q=ghi+jkl#lmn+opq',
  'I wrote this page\nhttps://example.com/test(test)?q=(q)#(h)',
  'this is my using relays: wss://relay.damus.io, wss://relay.snort.social, ws://localhost:3000',
  'ws://localhost:port',
  'this is pubkey\n#[0] #[1] #[12345678901234567890]',
  'this is pubkey\nnpub1srf6g8v2qpnecqg9l2kzehmkg0ym5f5rtnlsj6lhl8r6pmhger7q5mtt3q\nhello',
  'nostr:npub1srf6g8v2qpnecqg9l2kzehmkg0ym5f5rtnlsj6lhl8r6pmhger7q5mtt3q',
  'NOSTR:NPUB1SRF6G8V2QPNECQG9L2KZEHMKG0YM5F5RTNLSJ6LHL8R6PMHGER7Q5MTT3Q',
  'see this post\nnevent1qqs0cvww4xqsr3ntq3jufu07uzxu8v5mzrcakm0axququ42ymta4k4gths3gm\nhello',
  'see this post\nnevent1qgsfvgpavcnkuvs5a2fmd3u22a7rexnj08u7ulj3kghnhrqhvsagr8qqyr7rrn4fsyquv6cyvhz0rlhq3hpm9xcs78dkmlfs8q8923x6ldd42z8zs3a\nhello',
  'npub1namazu',
  'npub1a',
  'npub133vj8ycevdle0cq8mtgddq0xtn34kxkwxvak983dx0u5vhqnycyqj6tcz1',
  ':bunhd: :bunhd-pop: :sushi_maguro: Good morning! :pv:! :hello:world: :+1: ::: NOSTR :::',
  'おはようございます #nostr #日本語タグ #café 🐰 #rabbit',
  'https://example.com/path#fragment #hashtag :emoji: #[0]',
  'http://example.com?query=1#fragment',
  'https://example.com:8080/path',
  'https://example.com:123456/path',
  'xhttps://example.com https://',
  '#[abc] #[] #123 #_underscore #a-b',
  ':a:b:c: ::a: :a::b:',
  'nostr:npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq #tag',
  // URL の文字集合の境界（`?`、`<`、`>`、`\`、`~`）
  'Did you read https://example.com/post? <https://example.com/a>#tag',
  'https://example.com/page#:~:text=hello https://example.com?q=~x https://example.com/a\\b',
  'https://example.com/a/<b>/c?d<e>f#g<h>i "https://example.com/q?x=`y`"',
  'https://example.com/{a}|b^c https://example.com/a?b={c}#d|e',
];

// 再現できるように、固定の種から断片をつないで作る。
const fragments = [
  'hello ',
  '世界',
  '🐰',
  'https://example.com/a?b=c#d ',
  'wss://relay.example.com ',
  '#nostr ',
  '#日本語 ',
  ':wave: ',
  '#[3] ',
  'npub1srf6g8v2qpnecqg9l2kzehmkg0ym5f5rtnlsj6lhl8r6pmhger7q5mtt3q ',
  'nostr:nevent1qqs0cvww4xqsr3ntq3jufu07uzxu8v5mzrcakm0axququ42ymta4k4gths3gm ',
  'npub1invalid ',
  ':',
  '#',
  'http://a.b:12345/x(y) ',
  'https://example.com/p?q=~#:~:t ',
  '<https://example.com/a?>',
  '\n',
];

// URL のパス、クエリ、フラグメントの直後に ASCII の記号を 1 文字ずつ置き、文字集合のずれを漏れなく調べる。
const urlCharsetTexts = (): string[] => {
  const texts: string[] = [];
  for (let code = 0x20; code <= 0x7e; code += 1) {
    const c = String.fromCharCode(code);
    texts.push(`https://a.b/x${c}y z`, `https://a.b/x?q${c}y z`, `https://a.b/x#f${c}y z`);
    texts.push(`https://a.b${c}y z`, `https://a.b/${c}`, `https://a.b?${c}`, `https://a.b#${c}`);
  }
  return texts;
};

const generatedTexts = (): string[] => {
  const texts: string[] = [];
  let state = 123456789;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state;
  };
  for (let i = 0; i < 200; i += 1) {
    const count = 1 + (next() % 8);
    let text = '';
    for (let j = 0; j < count; j += 1) {
      text += fragments[next() % fragments.length];
    }
    texts.push(text);
  }
  return texts;
};

describe.skipIf(manifest == null)('wasm core (built tiers)', () => {
  const tiers = manifest == null ? [] : availableTiers(manifest);

  const instantiateTier = async (tier: WasmTier) => {
    const caps = await detectCapabilities();
    if (!isTierSupported(tier, caps)) {
      console.warn(`skip: this runtime does not support the "${tier}" tier`);
      return undefined;
    }

    const info = manifest?.tiers[tier];
    if (info == null) throw new Error(`tier not found in manifest: ${tier}`);

    const core = await instantiateCore(
      pathToFileURL(path.join(wasmDir, info.js)).href,
      fs.readFileSync(path.join(wasmDir, info.wasm)),
    );
    return { core, info };
  };

  it.each(tiers)('%s: should load and agree with the JavaScript reference', async (tier) => {
    const instantiated = await instantiateTier(tier);
    if (instantiated == null) return;
    const { core, info } = instantiated;

    expect(core.buildFeatures()).toBe(info.targetFeatures.join(','));

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const texts = [...sampleTexts, ...urlCharsetTexts(), ...generatedTexts()];
      const expected = texts.map((text) => parseTextNote(text));
      const actual = parseTextNotesWithCore(core, texts);
      expect(actual).toEqual(expected);
    } finally {
      warn.mockRestore();
    }
  });

  // 署名のコードが混ざると、秘密鍵でログインしない利用者もそれを取得することになる。
  it.each(tiers)('%s: should export nothing but the text parser', async (tier) => {
    const instantiated = await instantiateTier(tier);
    if (instantiated == null) return;
    const functions = Object.keys(instantiated.core).filter(
      (name) => !['default', 'initSync'].includes(name),
    );
    expect(functions.sort()).toEqual(['buildFeatures', 'scanTextNotes']);
  });

  it.each(tiers)(
    '%s: should finish on malformed TLV mentions, with the same nodes and warnings as JavaScript',
    async (tier) => {
      const instantiated = await instantiateTier(tier);
      if (instantiated == null) return;
      const { core } = instantiated;

      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        malformedTlvs.forEach(({ name, bech32 }) => {
          const text = `hello nostr:${bech32} #tag ${bech32}`;

          warn.mockClear();
          const actual = runWithTimeLimit(() => parseTextNotesWithCore(core, [text]));
          const actualWarnings = [...warn.mock.calls];

          warn.mockClear();
          const expected = runWithTimeLimit(() => parseTextNote(text));

          expect(actual, name).toEqual([expected]);
          expect(actualWarnings, name).toEqual(warn.mock.calls);
          expect(actualWarnings, name).toHaveLength(2);
        });
      } finally {
        warn.mockRestore();
      }
    },
  );
});
