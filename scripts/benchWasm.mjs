/**
 * wasm の処理と JavaScript の実装を同じ入力で計測する。
 *
 *   node scripts/buildWasm.mjs
 *   node scripts/benchWasm.mjs
 *
 * JavaScript 側は src/nostr/parseTextNote.ts の正規表現と nostr-tools の decode、
 * およびミュートキーワードの正規表現をそのまま使う。
 * wasm 側は区間の走査と bech32 の復号までで、ノード列への組み立ては含まない。
 * そのため本文解析の数値は、組み立ての分だけ wasm 側に有利である。
 */
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

import { decode } from 'nostr-tools/nip19';

const rootDir = path.resolve(import.meta.dirname, '..');
const wasmDir = path.join(rootDir, 'public', 'wasm');
const manifest = JSON.parse(fs.readFileSync(path.join(wasmDir, 'manifest.json'), 'utf8'));

const loadTier = async (tier) => {
  const info = manifest.tiers[tier];
  const glue = await import(pathToFileURL(path.join(wasmDir, info.js)).href);
  await glue.default({ module_or_path: fs.readFileSync(path.join(wasmDir, info.wasm)) });
  return glue;
};

const urlRegex =
  /(?<url>(?:https?|wss?):\/\/[-a-zA-Z0-9.]+(:\d{1,5})?(?:\/[-[\]~!$&'()*+.,:;@&=%\w]+|\/)*(?:\?[-[\]~!$&'()*+.,/:;%@&=\w?]+)?(?:#[-[\]~!$&'()*+.,/:;%@\w&=?#]+)?)/g;
const tagRefRegex = /(?:#\[(?<idx>\d+)\])/g;
const mentionRegex =
  /(?<mention>(?<nip19>nostr:)?(?<bech32>(?:npub|note|nprofile|nevent|naddr)1[ac-hj-np-z02-9]+))/gi;
const hashTagRegex = /#(?<hashtag>[\p{Letter}\p{Number}_]+)/gu;
const customEmojiRegex = /:(?<emoji>[\w-]+):/gu;

const parseJs = (text) => {
  const matches = [
    ...text.matchAll(urlRegex),
    ...text.matchAll(tagRefRegex),
    ...text.matchAll(mentionRegex),
    ...text.matchAll(hashTagRegex),
    ...text.matchAll(customEmojiRegex),
  ].sort((a, b) => a.index - b.index);
  let pos = 0;
  let nodes = 0;
  matches.forEach((match) => {
    if (match.index < pos) return;
    if (match.groups?.mention) {
      try {
        decode(match.groups.bech32);
      } catch {
        // 無効なメンションは通常のテキストになる
      }
    }
    nodes += 1;
    pos = match.index + match[0].length;
  });
  return nodes;
};

const texts = Array.from(
  { length: 1000 },
  () =>
    'おはようございます #nostr 今日は https://example.com/path?q=1 を見ました ' +
    'nostr:npub1srf6g8v2qpnecqg9l2kzehmkg0ym5f5rtnlsj6lhl8r6pmhger7q5mtt3q :wave: #[0] テキスト',
);
const encoder = new TextEncoder();
const encoded = texts.map((text) => encoder.encode(text));
const lengths = new Uint32Array(encoded.map((bytes) => bytes.length));
const joined = new Uint8Array(lengths.reduce((acc, len) => acc + len, 0));
{
  let offset = 0;
  encoded.forEach((bytes) => {
    joined.set(bytes, offset);
    offset += bytes.length;
  });
}

const measure = (label, rounds, fn) => {
  fn();
  const start = performance.now();
  let total = 0;
  for (let i = 0; i < rounds; i += 1) total += fn();
  const elapsed = performance.now() - start;
  console.log(`${label}: ${elapsed.toFixed(1)} ms (${total})`);
  return elapsed;
};

const main = async () => {
  console.log(`texts: ${texts.length} 件、1 件 ${texts[0].length} 文字`);
  const jsParse = measure('本文解析 JavaScript (20 周)', 20, () =>
    texts.reduce((acc, text) => acc + parseJs(text), 0),
  );
  for (const tier of Object.keys(manifest.tiers)) {
    const core = await loadTier(tier);
    const wasmParse = measure(
      `本文解析 wasm ${tier} (20 周)`,
      20,
      () => core.scanTextNotes(joined, lengths).length,
    );
    console.log(`  比: ${(jsParse / wasmParse).toFixed(2)} 倍`);
  }

  // アプリの経路は 1 件ずつの呼び出しで、UTF-8 への変換も含む。
  const jsSingle = measure('本文解析 JavaScript 1 件ずつ (20 周)', 20, () =>
    texts.reduce((acc, text) => acc + parseJs(text), 0),
  );
  for (const tier of Object.keys(manifest.tiers)) {
    const core = await loadTier(tier);
    const wasmSingle = measure(`本文解析 wasm ${tier} 1 件ずつ (20 周)`, 20, () =>
      texts.reduce((acc, text) => {
        const bytes = encoder.encode(text);
        return acc + core.scanTextNotes(bytes, new Uint32Array([bytes.length])).length;
      }, 0),
    );
    console.log(`  比: ${(jsSingle / wasmSingle).toFixed(2)} 倍`);
  }
};

main();
