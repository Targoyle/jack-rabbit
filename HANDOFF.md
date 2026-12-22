# HANDOFF.md

## 現在地（2026-12-22 更新）

### 状態

- 上流（syusui-s/rabbit の `e51b86c`）を clone し、フォークの土台を足した。
- リレーへの接続の扱いを変えた（`src/nostr/pool/`）。接続を諦めた WebSocket を閉じ、リレー 1 つにつき 1 本までにし、再接続に間隔を置く。
  タイムアウトしても 10 秒まではハンドシェイクを続けさせ、あとから開通したらその WebSocket を使う。
- リレーとの接続が切れると自動で再接続し、開いているカラムの購読を送り直す（同じく `src/nostr/pool/`）。
- X の埋め込み用スクリプト（`widgets.js`）は、X の投稿を最初に表示するときに読み込む（`src/fork/twitterWidgets.ts`）。上流では起動時に必ず読み込む。
  アプリの動作で上流と異なるのは、ここまでの 3 点である。
- 名前を「JackRabbit」にし、ウサギのアイコンに 8 ビット風のサングラスをかけた（`tools/make_icons.py` で生成）。
- https://jackrabbit.sabotenism.cc/ で公開している。公開用のビルドは `scripts/buildSite.mjs` で作る。
  「ソースコード」のリンクは、GitHub にある同じ commit のソースを指す。リンク切れを防ぐため、公開する前にその commit を push する。
  公開ビルドは wasm の全階層をビルドして含め、About の依存一覧に Rust クレートと標準ライブラリのライセンス表示を出す
  （`scripts/rustLicenses.mjs`）。
- Rust を 3 つの階層（baseline、simd、relaxed-simd）の wasm にビルドし、実行環境に合う階層を読み込む仕組みがある。
- 投稿本文の解析（区間の走査と bech32 の検証・復号）を Rust に移し、アプリに接続した。wasm が読み込めない環境では JavaScript の実装で動く。計測は `scripts/benchWasm.mjs`、結果は `docs/wasm-tiers.md` の末尾にある。
- コンテンツフィルタの正規表現をキャッシュするようにした。
- イベントの署名検証を Worker へ移した（`src/nostr/pool/` の `verifyGate.ts` ほか）。
  ソケットごとに EVENT メッセージを止めて Worker で検証し、不合格のものは配送しない。
  Worker が使えない場合は従来どおりメインスレッドで同期検証する。仕組みと計測は `docs/wasm-tiers.md` の末尾にある。
- uv の Python 環境（`tools/`）、エージェント用の文書（AGENTS.md、`docs/`）、ライセンス調査（`docs/licensing/`）がある。

### 動作確認済み

2026-12-21 から 22 にかけて確認した。

| コマンド                                      | 結果                                             |
| --------------------------------------------- | ------------------------------------------------ |
| `npm test`                                    | 32 ファイル、344 件が成功                        |
| `npm run tsc`                                 | 成功                                             |
| `npm run lint`                                | エラー 0 件、warning 13 件（すべて上流のコード） |
| `npm run build`                               | 成功。`dist/wasm/` に 7 ファイルがコピーされる   |
| `node scripts/buildWasm.mjs`                  | 3 階層とも成功（61,532、61,407、61,934 バイト）  |
| `cargo test --workspace`、`cargo fmt --check` | 成功                                             |
| `uv run pytest`、`uv run ruff check tools`    | 成功                                             |

wasm の 3 階層は、Node.js 上で読み込み、JavaScript の実装と結果が一致することを確認した（`src/wasm/core.test.ts`）。

WebSocket の修正は、ブラウザ（Chromium 156）で修正前のプールと比較した。
応答しないサーバーに対して、修正前は 62 秒で 11 本の WebSocket が残り、修正後は残らなかった。
応答に 5 秒かかるサーバーには、開通と同時につながることも確認した。
数値と方法は `docs/websocket-exhaustion.md` にある。

公開中のサイトを、ほかの Nostr クライアント 4 つと同時に Edge 159 で開いた。どのタブからも新しい WebSocket を開けた。数分の確認である。

アプリの画面でも、同じブラウザで次を確認した（`npm run dev` と本番ビルドの両方）。

- ログインすると、初期設定の 7 リレーのうち 6 つにつながり、日本語カラムに投稿が流れる。`wss://relay.damus.io` は修正の有無にかかわらず、約半分の試行が失敗する。
- 応答しないリレーを設定に足しても、そのリレーへの WebSocket は同時に 1 本を超えない（`npm run dev` だけで確認）。
- `loadCore()` を呼ぶと `relaxed-simd` が選ばれる。3 階層とも、結果が JavaScript の実装と一致する（`npm run dev` だけで確認）。

X の埋め込みは、部品だけを画面に置いて確認した（Chrome 159）。
画面の外にある間とプレビューを隠している間は `widgets.js` を読み込まず、表示すると 1 回だけ読み込み、ツイートが表示される。
読み込みに失敗すると、ただのリンクに戻る。

署名検証の Worker 化は、ブラウザ（HeadlessChrome 158）で計測用のページを使って確認した。
Worker が実際に起動し、1,000 件の検証が通り、メインスレッド占有が 1 件あたり約 30 マイクロ秒になった
（従来は約 760 マイクロ秒）。アプリの画面も同じブラウザで開けることを確認した。
公開中のサイトでも、Worker が起動し、実際のリレーから届いた投稿がタイムラインに流れることを確認した。

署名には代わりの関数（常に失敗する）を使ったので、投稿、リアクション、フォローは確認していない。
ホームと通知のカラムも、使い捨ての公開鍵なので空のままだった。

### 未解決・進行中

- 「ほかのタブで WebSocket がつながらなくなる」症状は、Chromium 156 では、同じリレーへの接続に限って再現した。
  止まったハンドシェイクが、ほかのタブから同じ IP アドレスとポートへの接続を待たせる。これを短くする修正は入れた。
  Edge 159 では再現できていない。Edge での原因は特定できていない（`docs/websocket-exhaustion.md`）。
- 購読の再開は、ページの側から WebSocket を閉じて確認しただけである。PC のスリープからの復帰は試していない。
- 実際の署名拡張を使った投稿の確認が残っている。
- WebSocket の修正には既知の制約がある（`docs/websocket-exhaustion.md` の「既知の制約」）。
- nostr-wasm が内包する libsecp256k1 の許諾文が、公開物に出ていない（`docs/licensing/npm-dependencies.md` の 3 節）。
- 共有メモリのスレッドを使う階層は未着手。nightly の導入が要る（`docs/setup.md`）。
- アイコンは上流のロゴの改変で、上流の作者の許諾は得ていない（`docs/licensing/fork-obligations.md`）。

### 次の一手

1. 実際の署名拡張を使って、ログイン、投稿、リアクションを確認する。
1. 症状が出るブラウザで、設定に応答しないリレーを足し、修正の効果をアプリの画面で確認する（手順は `docs/websocket-exhaustion.md` の末尾）。
1. 設定から外したリレーの接続を閉じる（対策 4）。
1. 署名検証の Worker の本数と、CPU 制限の無い環境での計測を確かめる。
1. libsecp256k1、nostr-wasm、webln の許諾文を、About 画面の依存一覧に足す。
1. 選ばれた wasm の階層を About 画面に表示する。
1. 本文解析を複数件まとめて渡す経路を、タイムラインの初期表示などに足すかどうかを計測で決める。
1. バグ報告を受ける場所（GitHub の Issues）を有効にするかを決める。有効にしたら、About 画面のバグ報告のボタンを戻す。

### 注意・ハマりどころ

- `git status` で全ファイルが変更ありに見えたら、改行コードの扱いが変わった直後である。`git diff` が空なら `git add --renormalize .` で解消する。
- cargo のビルド生成物は `target/` ではなく `.build/cargo/` にある。`target/` を作ると、pre-commit の `checkSecrets` が毎回その中を全部読む。
- wasm-bindgen の CLI（`.tools/bin/`）とクレートのバージョンは、常に同じにする。片方だけ上げるとビルドが止まる。
- `src/wasm/loader.ts` は、生成された JS を実行時の URL から動的 import する。Vite の import 解析を通さないので、ビルド時にはエラーにならない。壊れていても気づけるのは実行時である。
- `rust-toolchain.toml` の `channel` を、導入していないバージョンに変えると、rustup が自動でダウンロードする。
- リレーへの接続に関する不具合を調べるときは、`src/nostr/pool/` が間に入っていることを思い出す。
  待ち時間の間と、タイムアウトしたハンドシェイクを続けさせている間の接続要求は、本物の WebSocket を作らずに「websocket error」で失敗する。
