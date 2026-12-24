# AGENTS.md

このファイルが正本。CLAUDE.md はこれを読み込むだけのポインタ。
毎セッション丸ごと読まれるので 200 行以内に保ち、詳細は「地図」の先に書く。

特定の PC や人だけに当てはまる指示と記録は、名前に `.local.` を含むファイルに分けてある。
git 管理外なので、無ければ飛ばす。あれば、作業の前に次のファイルを必ず読む。

@AGENTS.local.md

## プロジェクト概要

jack-rabbit は、Nostr クライアント [Rabbit](https://github.com/syusui-s/rabbit)（SolidJS、Vite、TypeScript、AGPL-3.0-or-later）のフォーク。
目的は 2 つある。

- 重い処理を Rust で書いて WebAssembly にし、実行環境に応じて SIMD、Relaxed SIMD、マルチスレッド、WebGPU を使い分けて高速化する。
- 長時間開いたままにすると、ほかのタブで WebSocket がつながらなくなる問題を解消する。

現在のフェーズは土台づくり。進み具合と次の一手は HANDOFF.md にある。

## 環境

- 生成物、キャッシュ、ツールはプロジェクトのフォルダの中に置く。
  - npm は `node_modules/`、uv は `.venv/` と `.uv-cache/`、CLI は `.tools/`（`cargo install --root .tools`）、cargo のビルド生成物は `.build/`、wasm の生成物は `public/wasm/`。
- 使うのは Node.js 24 以降と npm、Rust stable（`wasm32-unknown-unknown` ターゲット）、uv。
- 導入の手順と、プロジェクトの外に残るキャッシュの一覧は `docs/setup.md`。

## よく使うコマンド

| 目的                              | コマンド                                                                                            |
| --------------------------------- | --------------------------------------------------------------------------------------------------- |
| 開発サーバー                      | `npm run dev`（http://localhost:3000）                                                              |
| wasm のビルド                     | `node scripts/buildWasm.mjs`（階層を絞るときは `--tier simd`）                                      |
| TypeScript のテスト、型検査、lint | `npm test`、`npm run tsc`、`npm run lint`                                                           |
| Rust のテスト、lint               | `cargo test --workspace`、`cargo clippy --workspace --target wasm32-unknown-unknown -- -D warnings` |
| 公開用のビルド（先に push する）  | `node scripts/buildSite.mjs`                                                                        |
| Python のテスト、lint             | `uv run pytest`、`uv run ruff check tools`                                                          |

## ルール

- [MUST] 上流のファイルへの変更は最小限にする。フォーク独自のものは、新しいファイルか新しいフォルダに置く。
  上流の変更を取り込むときの衝突を減らすため。上流のファイルを変えたら `docs/upstream-sync.md` の一覧に足す。
- [MUST] wasm は任意の加速として扱う。どの処理にも JavaScript の実装を残し、wasm を読み込めない環境でも同じ結果で動くようにする。
- [MUST] wasm の処理には、JavaScript の実装と結果を突き合わせるテストを、ビルドしたすべての階層について書く。見本は `src/wasm/core.test.ts`。
- [MUST] 本番ビルド（`npm run build`）を Python に依存させない。Python は計測や集計などの開発用ツールに限る。
- [MUST] ライセンスは AGPL-3.0-or-later。上流の著作権表示と、ファイル先頭のライセンス表示を消さない。
  依存を足す前に `docs/licensing/README.md` の許可リストを確認する。
- [MUST] 公開リポジトリへの push と Web へのデプロイの前に、`docs/licensing/fork-obligations.md` の 5 節の一覧を済ませる。
- [MUST] 秘密鍵（`nsec1...`）をファイルに書かない。上流の `scripts/checkSecrets.mjs` が commit 時に検査する。
- [MUST] このリポジトリは公開している。特定の PC、サーバー、人に関する情報は、ファイルにも commit メッセージにも書かない。
  書く必要があるものは、名前に `.local.` を含むファイル（git 管理外）に置く。
- [SHOULD] 高速化は計測と組にして入れる。JavaScript の実装との差を数値で記録する。
- [SHOULD] TypeScript は上流の書き方に合わせる（`@/` から始まる import、Prettier、ESLint）。
- [SHOULD] 大きな生成物は、名前が `.` で始まるフォルダに置く。`checkSecrets.mjs` は、それ以外のフォルダを commit のたびに全部読む。
- commit メッセージは、絵文字 1 文字と日本語の短文（例：`🔧 wasm の階層ビルドを追加`）。

## 地図

| 場所                | 中身                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/`              | 上流のアプリ本体。`src/nostr/` がリレーとの通信、`src/components/` が画面                                                                                                                                                                                                                                                                                                           |
| `src/wasm/`         | フォークで足した、wasm の読み込みと機能検出                                                                                                                                                                                                                                                                                                                                         |
| `src/fork/`         | フォークで足した、名前やソースのリンクなどの情報。文言（`locales/`）、バグ報告（`feedback/`）、秘密鍵のログインの画面（`signer/`）、チャンネルの発言の表示（`channel/`）、投稿に埋め込む表示（`embed/`）、新しいバージョンの通知（`update/`）、アップロード前の画像の変換（`upload/`）、リレーの URL からのカラムの追加（`relay/`）、リアクションのカスタム絵文字の追加（`emoji/`） |
| `src/nostr/pool/`   | フォークで足した、リレーへの接続の管理（再接続、ページが戻ったときの点検、使わなくなったリレーの切断）と署名検証の Worker 化                                                                                                                                                                                                                                                        |
| `src/nostr/signer/` | フォークで足した、署名の切り替え（NIP-07 と、秘密鍵を持つ Worker）                                                                                                                                                                                                                                                                                                                  |
| `crates/core/`      | 投稿の本文の解析を wasm にする Rust のクレート（`jack-rabbit-core`）                                                                                                                                                                                                                                                                                                                |
| `crates/signer/`    | 秘密鍵での署名を wasm にする Rust のクレート（`jack-rabbit-signer`）。署名用の Worker だけが読み込む                                                                                                                                                                                                                                                                                |
| `crates/bech32/`    | 上の 2 つが使う bech32 の部品（`jack-rabbit-bech32`）                                                                                                                                                                                                                                                                                                                               |
| `scripts/`          | ビルド用の Node スクリプト。フォークで足したのは `buildWasm.mjs`、`buildSite.mjs`、`rustLicenses.mjs`、`bundledNotices.mjs`（補う許諾文は `licenses/`）、計測用 2 本                                                                                                                                                                                                                |
| `tools/`            | 開発用の Python スクリプト（uv）                                                                                                                                                                                                                                                                                                                                                    |
| `public/wasm/`      | wasm の生成物（git 管理外）                                                                                                                                                                                                                                                                                                                                                         |
| `docs/`             | 手順と参照情報（下の索引）                                                                                                                                                                                                                                                                                                                                                          |
| `HANDOFF.md`        | 今の状態と次の一手                                                                                                                                                                                                                                                                                                                                                                  |

### 索引

- `docs/setup.md`：環境の作り方、プロジェクトの外に残るキャッシュ、pre-commit フック
- `docs/wasm-tiers.md`：wasm の階層、機能検出、スレッドと WebGPU の前提、処理を足す手順
- `docs/websocket-exhaustion.md`：WebSocket がつながらなくなる問題の原因と対策
- `docs/local-signer.md`：秘密鍵でのログインの仕組み、秘密鍵がある場所、防げることと防げないこと
- `docs/upload-conversion.md`：画像を手元で変換してから、そのまま保存させる仕組みと、サーバーに任せる場合
- `docs/mobile-post-form.md`：スマートフォンの投稿フォームの配置と、キーボードの高さの扱い
- `docs/feedback.md`：バグ報告で送る内容と、受け取るサーバーの仕様
- `docs/upstream-sync.md`：上流の取り込み方と、フォークが変更した上流のファイルの一覧
- `docs/licensing/README.md`：ライセンス調査の結論、許可リスト、未決事項

## 認証情報

このプロジェクトが必要とする API キーやトークンは、今のところ無い。
必要になったら `.env`（git 管理外）に置き、キー名と説明だけを `.env.sample` に書く。
