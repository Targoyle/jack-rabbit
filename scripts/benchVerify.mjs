/**
 * 署名検証の計測。メインスレッドで同期検証した場合と、Worker に移した場合を比べる。
 *
 *   node scripts/benchVerify.mjs
 *
 * Node.js 上の計測である。Worker は worker_threads で代用し、バッチの大きさは
 * src/nostr/pool/verifyWorkerClient.ts の既定値（16 件）に合わせる。
 * ブラウザでの実測値は docs/wasm-tiers.md にある。
 */
import { Worker } from 'node:worker_threads';

import { finalizeEvent, generateSecretKey, getEventHash } from 'nostr-tools/pure';
import { initNostrWasm } from 'nostr-wasm';

const EVENT_COUNT = 1000;
const BATCH_SIZE = 16;

const secretKey = generateSecretKey();
const events = [];
for (let i = 0; i < EVENT_COUNT; i += 1) {
  const event = finalizeEvent(
    {
      kind: 1,
      created_at: 1_700_000_000 + i,
      tags: [
        ['t', 'test'],
        ['p', 'a'.repeat(64)],
      ],
      content: `hello world ${i} これはテスト投稿です。https://example.com/${i} #nostr`,
    },
    secretKey,
  );
  events.push(JSON.parse(JSON.stringify(event)));
}
const raws = events.map((event) => JSON.stringify(['EVENT', 'sub:1', event]));

const report = (label, totalMs, count = EVENT_COUNT) => {
  console.log(
    `${label}: ${totalMs.toFixed(1)} ms / ${count} 件、` +
      `1 件あたり ${((totalMs / count) * 1000).toFixed(1)} マイクロ秒、` +
      `${Math.round(count / (totalMs / 1000))} 件/秒`,
  );
};

const nw = await initNostrWasm();

// 従来方式: メインスレッドで 1 件ずつ同期検証する。
{
  const start = performance.now();
  let maxMs = 0;
  events.forEach((event) => {
    const one = performance.now();
    nw.verifyEvent(event);
    maxMs = Math.max(maxMs, performance.now() - one);
  });
  report('同期検証（nostr-wasm、メインスレッド）', performance.now() - start);
  console.log(`  1 件の最大占有: ${maxMs.toFixed(2)} ms`);
}

// Worker 化後、メインスレッドに残る仕事: id ハッシュの再計算とキャッシュ参照。
{
  const cache = new Set(events.map((event) => `${event.id}:${event.sig}:${event.pubkey}`));
  const start = performance.now();
  let hits = 0;
  events.forEach((event) => {
    if (getEventHash(event) === event.id && cache.has(`${event.id}:${event.sig}:${event.pubkey}`)) {
      hits += 1;
    }
  });
  report(`キャッシュ参照（id ハッシュ再計算込み、${hits} 件一致）`, performance.now() - start);
}

const workerSource = `
import { parentPort } from 'node:worker_threads';
import { initNostrWasm } from 'nostr-wasm';
const nw = await initNostrWasm();
parentPort.on('message', ({ batchId, raws }) => {
  const results = raws.map((raw) => {
    try {
      nw.verifyEvent(JSON.parse(raw)[2]);
      return true;
    } catch {
      return false;
    }
  });
  parentPort.postMessage({ batchId, results });
});
parentPort.postMessage({ ready: true });
`;

const runWorkers = async (workerCount) => {
  const workers = Array.from(
    { length: workerCount },
    () => new Worker(workerSource, { eval: true, type: 'module' }),
  );
  await Promise.all(
    workers.map(
      (worker) =>
        new Promise((resolve) => {
          worker.once('message', resolve);
        }),
    ),
  );
  const batches = [];
  for (let i = 0; i < raws.length; i += BATCH_SIZE) {
    batches.push(raws.slice(i, i + BATCH_SIZE));
  }
  let nextBatch = 0;
  let verified = 0;
  const start = performance.now();
  await Promise.all(
    workers.map(
      (worker) =>
        new Promise((resolve) => {
          const sendNext = () => {
            if (nextBatch >= batches.length) {
              resolve();
              return;
            }
            const batchId = nextBatch;
            nextBatch += 1;
            worker.postMessage({ batchId, raws: batches[batchId] });
          };
          worker.on('message', ({ results }) => {
            verified += results.filter(Boolean).length;
            sendNext();
          });
          sendNext();
        }),
    ),
  );
  const totalMs = performance.now() - start;
  await Promise.all(workers.map((worker) => worker.terminate()));
  report(`Worker ${workerCount} 本（${verified} 件が有効）`, totalMs);
};

for (const workerCount of [1, 2, 4]) {
  await runWorkers(workerCount);
}
