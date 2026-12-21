# wasm の階層と、実行環境に応じた使い分け

同じ Rust のソースを、ターゲット機能を変えて複数回ビルドする。
このビルド 1 つずつを**階層**と呼ぶ。
実行時に環境の機能を調べ、使える階層のうち最も速いものを読み込む。

## 階層の一覧

| 階層           | ターゲット機能           | 必要な実行環境                  | 状態     |
| -------------- | ------------------------ | ------------------------------- | -------- |
| `relaxed-simd` | `+simd128,+relaxed-simd` | Relaxed SIMD に対応したエンジン | ビルド可 |
| `simd`         | `+simd128`               | 固定幅 SIMD に対応したエンジン  | ビルド可 |
| `baseline`     | Rust の既定              | WebAssembly が使えること        | ビルド可 |
| （未実装）     | `+atomics` と共有メモリ  | `crossOriginIsolated` なページ  | 未着手   |

`baseline` も、Rust 1.96 が既定で有効にする機能（bulk-memory、multivalue、mutable-globals、nontrapping-fptoint、reference-types、sign-ext）を前提にする。
これらに対応しないエンジンでは wasm を読み込めず、JavaScript の実装で動く。

階層の定義は 2 か所にあり、名前をそろえる必要がある。

- `scripts/buildWasm.mjs` の `tiers`：ビルドに使うターゲット機能
- `src/wasm/tiers.ts` の `WasmTiers`：実行時の優先順位と、階層ごとの必要条件

## 実行時の流れ

1. `detectCapabilities()`（`src/wasm/capabilities.ts`）が、環境の機能を調べる。
   wasm の機能は、その機能の命令を 1 つだけ含む最小のモジュールを `WebAssembly.validate` に通して判定する。
2. `loadCore()`（`src/wasm/loader.ts`）が `public/wasm/manifest.json` を取得し、ビルド済みの階層を知る。
3. `selectTier()` が、環境が対応していて、かつビルド済みの階層のうち、優先度が最も高いものを選ぶ。
4. 選んだ階層の JS と wasm を読み込む。`buildFeatures()` の戻り値を manifest と比較し、食い違えば警告を出す。
5. manifest が無い、対応する階層が無い、初期化に失敗した、のいずれでも `loadCore()` は `undefined` を返す。
   呼び出し側は、その場合に JavaScript の実装を使う。

`loadCore()` は、まだアプリのどこからも呼ばれていない。

## 生成物をビルドから切り離している理由

wasm の生成物は `public/wasm/` に置き、TypeScript からは実行時の動的 import でだけ参照する。
Vite も tsc も wasm の有無を知らないので、Rust が無い環境でも `npm run build`、`npm run tsc`、`npm test` が通る。
上流の CI と同じ手順でビルドでき、上流の変更を取り込むときに wasm のビルドが障害にならない。

その代わり、Vite がファイル名にハッシュを付けてくれない。
`loadCore()` は、manifest にある wasm の SHA-256 の先頭 16 桁を URL のクエリに付けて、内容が変わったら URL も変わるようにしている。

## 処理を足す手順

1. 置き換える JavaScript の実装を特定し、テストがあることを確認する。この実装を正とする。
2. `crates/core/src/` にスカラー実装を書き、ネイティブのテスト（`cargo test`）を通す。
3. SIMD の実装は `#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]` で差し替える。
   どの階層でも同じ結果を返すようにする。見本は `crates/core/src/probe.rs`。
4. `crates/core/src/lib.rs` で `#[wasm_bindgen]` を付けて公開し、`src/wasm/loader.ts` の `CoreModule` に型を足す。
5. ビルドしたすべての階層で、JavaScript の実装と結果を突き合わせるテストを書く。見本は `src/wasm/core.test.ts`。
6. JavaScript の実装との速度の差を計測して記録する。

Relaxed SIMD の命令は、エンジンや CPU によって結果が変わりうる。
突き合わせのテストで結果が一致する使い方（fused multiply-add の丸めに依存しない、など）に限る。

`probe.rs` の `sum_bytes` は、この流れが通ることを確認するための処理で、アプリでは使わない。
実処理を足したら消してよい。

## マルチスレッドの 2 つの方式

**Worker ごとに wasm を持つ方式**：Web Worker を複数立て、それぞれが wasm のインスタンスを持ち、メッセージでデータを渡す。
stable の Rust でビルドでき、ページへの特別な条件も無い。
署名検証のように、1 件ずつ独立した処理を多数こなす用途に合う。

**共有メモリの方式**：1 つの wasm のメモリを複数のスレッドで共有する（wasm-bindgen-rayon）。
データをコピーせずに分割して処理できるが、条件が 2 つある。

- ビルドに nightly と `-Z build-std` が要る（`docs/setup.md`）。
- ページが `crossOriginIsolated` でなければ `SharedArrayBuffer` を使えない。
  そのためには、レスポンスに COOP と COEP のヘッダーが要る。

2 つ目の条件は、このアプリでは影響が大きい。
Rabbit は投稿に含まれる任意のホストの画像や動画を表示し、YouTube や X の埋め込みも使う。
COEP を `require-corp` にすると、CORP ヘッダーを返さないホストの画像が表示されなくなる。
`credentialless` なら表示できるが、対応するブラウザが限られる。
また、GitHub Pages ではレスポンスヘッダーを設定できない。

以上の COEP とブラウザ対応の記述は、手元では検証していない。採用を決める前に、対象のブラウザで確認する。

方針として、まず Worker ごとに wasm を持つ方式を使う。
共有メモリの方式は、`detectCapabilities()` の `sharedMemoryThreads` が真の環境でだけ使う追加の階層として、あとから足す。

## WebGPU の位置づけ

`detectCapabilities()` の `webgpu` は、`navigator.gpu.requestAdapter()` が adapter を返したときに真になる。
WebGPU を使う処理は、まだ無い。

WebGPU が効くのは、同じ形の計算を大量にまとめて流せる処理である。
GPU へのデータの転送と結果の読み戻しに時間がかかるので、件数が少ない処理や、1 件ずつ届くデータには向かない。
候補を選ぶときは、まとめて処理できる件数を先に見積もる。

## 高速化の候補

以下は、上流のコードを読んで見つけた候補である。どれも計測はしていない。

| 候補                 | 場所                           | 所見                                                                                             |
| -------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------ |
| イベントの署名検証   | `src/nostr/usePool.ts`         | すでに nostr-wasm（libsecp256k1）を使うが、メインスレッドで実行している。Worker へ移す余地がある |
| 投稿の本文の解析     | `src/nostr/parseTextNote.ts`   | 表示する投稿ごとに正規表現で解析する                                                             |
| コンテンツフィルタ   | `src/core/contentFilter.ts`    | 正規表現のフィルタを適用するたびに `new RegExp` を作る。JavaScript のままでも改善の余地がある    |
| タイムラインへの挿入 | `src/nostr/useSubscription.ts` | イベントが届くたびに配列をコピーする。既定の上限は 50 件なので、効果は小さい見込み               |

文字列を wasm に渡すと、UTF-16 から UTF-8 への変換とコピーが入る。
短い文字列を 1 件ずつ渡す処理は、JavaScript の実装より遅くなりうる。
wasm に移すなら、複数件をまとめて渡せる形にする。
