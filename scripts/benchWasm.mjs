/**
 * 投稿の本文の解析を、アプリと同じ関数で計測する。タイムラインを 1 回表示する分の件数ごとに、
 * JavaScript の実装、wasm を 1 件ずつ呼ぶ経路（アプリの経路）、wasm にまとめて渡す経路を比較する。
 *
 *   node scripts/buildWasm.mjs
 *   node scripts/benchWasm.mjs
 *
 * 「初回」は、新しいプロセスで 1 回だけ解析した時間。画面を開いた直後の、まだ最適化されていない状態にあたる。
 * 「2 回目以降」は、同じプロセスで繰り返したときの中央値。
 * どちらも、wasm の読み込みと初期化は含まない。結果と、そこから決めたことは docs/wasm-tiers.md にある。
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

import * as nip19 from 'nostr-tools/nip19';

const rootDir = path.resolve(import.meta.dirname, '..');
const wasmDir = path.join(rootDir, 'public', 'wasm');
const outDir = path.join(rootDir, '.build', 'bench');
const bundlePath = path.join(outDir, 'textNote.mjs');

const noteCounts = [20, 50, 300];
const firstRunSamples = 15;
const repeatedRunSamples = 300;

/** src/ の実物の関数を、Node.js とブラウザの両方で読める 1 つのファイルにまとめる。 */
export const buildBundle = async () => {
  // 子プロセスでは使わないので、ここで読み込む。
  const { build } = await import('vite');
  const entry = 'virtual:bench-entry';
  await build({
    root: rootDir,
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    resolve: { alias: { '@/': `${rootDir}/src/` } },
    plugins: [
      {
        name: 'bench-entry',
        resolveId: (id) => (id === entry ? `\0${entry}` : undefined),
        load: (id) =>
          id === `\0${entry}`
            ? `export { default as parseTextNote } from '@/nostr/parseTextNote';
               export { parseTextNotesWithCore } from '@/wasm/textNoteScanner';`
            : undefined,
      },
    ],
    build: {
      target: 'esnext',
      outDir,
      emptyOutDir: true,
      modulePreload: false,
      rolldownOptions: {
        input: entry,
        preserveEntrySignatures: 'strict',
        output: { entryFileNames: path.basename(bundlePath) },
      },
    },
  });
  return bundlePath;
};

const hexOf = (seed) =>
  Array.from({ length: 32 }, (_, i) => ((seed * 31 + i * 73 + 41) & 0xff).toString(16))
    .map((byte) => byte.padStart(2, '0'))
    .join('');

const npub = (i) => nip19.npubEncode(hexOf(i));
const nevent = (i) =>
  nip19.neventEncode({
    id: hexOf(i + 1),
    relays: ['wss://relay.example.com/', 'wss://nostr.example.org/'],
    author: hexOf(i + 2),
  });
const nprofile = (i) =>
  nip19.nprofileEncode({ pubkey: hexOf(i + 3), relays: ['wss://relay.example.com/'] });
const image = (i) => `https://image.example.com/${hexOf(i)}.jpg`;

const longJapanese =
  '週末に古いパソコンを片付けていたら、昔書いた日記が出てきました。読み返すと、同じことで何度も悩んでいて、' +
  '自分はあまり変わっていないのだなと思います。それでも、書いておいたおかげで思い出せることが多く、' +
  'これからも短くてよいので続けてみるつもりです。\n\n写真も何枚か残っていたので、あとで整理して載せます。';
const longEnglish =
  'I spent the evening moving my notes to a new client and it went better than expected. ' +
  'The timeline loads quickly, the relay list survived the move, and the custom emoji finally show up. ' +
  'Still looking for a good way to follow long threads without losing my place, so tips are welcome.';

// ふつうのタイムラインを想定した文。短い文が多く、一部にリンク、画像、引用、メンション、絵文字がある。
const typicalNotes = [
  () => 'おはようございます',
  () => '今日は寒いですね。コーヒーを飲んでから出かけます ☕',
  () => 'GM',
  (i) => `お昼ごはん 🍜\n${image(i)}`,
  () => longJapanese,
  (i) => `これは分かりやすい\nnostr:${nevent(i)}`,
  () => ':wave: おつかれさまでした :sushi_maguro:',
  () => longEnglish,
  (i) => `nostr:${npub(i)} さん、ありがとうございます！`,
  () => '眠い',
  (i) =>
    `新しいバージョンを公開しました。 https://example.com/releases/v1.${i}.0?lang=ja#changes #nostr`,
  () => '電車が遅れている。次の駅で乗り換えたほうが早いかもしれない',
  () => 'わかる',
  (i) => `夕焼けがきれいだった\n${image(i)}\n${image(i + 9)}\n#写真 #空`,
];

// 上限を見るための文。どの投稿も長く、リンク、メンション、引用、ハッシュタグ、絵文字をすべて含む。
const heavyNote = (i) =>
  [
    longJapanese,
    `nostr:${nprofile(i)} と nostr:${npub(i)} が紹介していた記事です。 #nostr #日本語 #読書`,
    `https://example.com/articles/${i}?from=timeline&lang=ja#summary`,
    longEnglish,
    `:wave: :sushi_maguro: ${image(i)} ${image(i + 5)}`,
    `nostr:${nevent(i)} nostr:${nevent(i + 7)}`,
  ].join('\n');

/** 投稿の本文を作る。アプリの本文は JSON.parse の結果なので、文字列の内部表現をそれに合わせる。 */
export const createTexts = (kind, count) =>
  JSON.parse(
    JSON.stringify(
      Array.from({ length: count }, (_, i) =>
        kind === 'heavy' ? heavyNote(i) : typicalNotes[i % typicalNotes.length](i),
      ),
    ),
  );

/** 計測する経路。どれも、アプリの画面が受け取るのと同じノード列まで作る。 */
export const createPaths = ({ parseTextNote, parseTextNotesWithCore }, core) => ({
  javascript: (texts) => texts.map((text) => parseTextNote(text)),
  single: (texts) => texts.map((text) => parseTextNotesWithCore(core, [text])[0]),
  batch: (texts) => parseTextNotesWithCore(core, texts),
});

export const readManifest = () =>
  JSON.parse(fs.readFileSync(path.join(wasmDir, 'manifest.json'), 'utf8'));

const loadTier = async (tier) => {
  const info = readManifest().tiers[tier];
  const glue = await import(pathToFileURL(path.join(wasmDir, info.js)).href);
  await glue.default({ module_or_path: fs.readFileSync(path.join(wasmDir, info.wasm)) });
  return glue;
};

const loadPaths = async (tier) =>
  createPaths(await import(pathToFileURL(bundlePath).href), await loadTier(tier));

const elapsedMs = (fn) => {
  const start = performance.now();
  fn();
  return performance.now() - start;
};

export const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

/** 子プロセスの側。1 回だけ解析して、かかった時間を出力する。 */
const runFirst = async (tier, pathName, kind, count) => {
  const paths = await loadPaths(tier);
  const texts = createTexts(kind, Number(count));
  console.log(elapsedMs(() => paths[pathName](texts)));
};

const measureFirst = (tier, pathName, kind, count) =>
  median(
    Array.from({ length: firstRunSamples }, () =>
      Number(
        execFileSync(
          process.execPath,
          [import.meta.filename, '--first', tier, pathName, kind, String(count)],
          { encoding: 'utf8' },
        ),
      ),
    ),
  );

const measureRepeated = (paths, kind, count) => {
  const names = Object.keys(paths);
  const times = Object.fromEntries(names.map((name) => [name, []]));
  // 経路を 1 回ごとに入れ替えて、PC の負荷の変化がどの経路にも同じようにかかるようにする。
  for (let i = -50; i < repeatedRunSamples; i += 1) {
    names.forEach((_, k) => {
      const name = names[(i + 60 + k) % names.length];
      const texts = createTexts(kind, count);
      const elapsed = elapsedMs(() => paths[name](texts));
      if (i >= 0) times[name].push(elapsed);
    });
  }
  return Object.fromEntries(names.map((name) => [name, median(times[name])]));
};

const main = async () => {
  await buildBundle();
  const tiers = Object.keys(readManifest().tiers);
  for (const kind of ['typical', 'heavy']) {
    const chars = createTexts(kind, 300).reduce((sum, text) => sum + text.length, 0) / 300;
    console.log(`\n${kind}：1 件あたり平均 ${chars.toFixed(0)} 文字（単位はミリ秒）`);
    for (const count of noteCounts) {
      for (const tier of tiers) {
        const first = Object.fromEntries(
          ['javascript', 'single', 'batch'].map((name) => [
            name,
            measureFirst(tier, name, kind, count),
          ]),
        );
        const repeated = measureRepeated(await loadPaths(tier), kind, count);
        const row = (label, t) =>
          `${label} JavaScript ${t.javascript.toFixed(3)}、1 件ずつ ${t.single.toFixed(3)}、` +
          `まとめて ${t.batch.toFixed(3)}（差 ${(t.single - t.batch).toFixed(3)}、` +
          `比 ${(t.single / t.batch).toFixed(2)}）`;
        console.log(`  ${String(count).padStart(3)} 件 ${tier.padEnd(12)} ${row('初回', first)}`);
        console.log(`  ${' '.repeat(19)} ${row('2 回目以降', repeated)}`);
      }
    }
  }
};

if (process.argv[1] === import.meta.filename) {
  if (process.argv[2] === '--first') await runFirst(...process.argv.slice(3));
  else await main();
}
