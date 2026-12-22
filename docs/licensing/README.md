# ライセンス調査の索引

調査日は 2026-12-21、対象は上流の `e51b86c` である。
法的助言ではない。判断が分かれる点は、各文書が「解釈」と明記している。

| 文書                                         | 内容                                                                          |
| -------------------------------------------- | ----------------------------------------------------------------------------- |
| [fork-obligations.md](./fork-obligations.md) | 上流のライセンスの状態、AGPL のフォークが負う義務、名前とロゴ、やることの一覧 |
| [npm-dependencies.md](./npm-dependencies.md) | npm の依存 146 件の棚卸し、About 画面の一覧の取りこぼし、外部リソース         |
| [rust-crates.md](./rust-crates.md)           | これから使う候補のクレートのライセンス、標準ライブラリ、検査の仕組みの提案    |

## 結論

- 上流は AGPL-3.0-or-later で、フォークして改変することに支障は無い。
- npm の本番依存 146 件に、上流の許可リストに無いライセンスは無い。すべて AGPL-3.0-or-later の成果物に同梱できると読める。
- 公開リポジトリへ push する前と、Web へデプロイする前に、それぞれ済ませることがある。一覧は fork-obligations.md の 5 節にある。
  このうち、README への改変の表示と、CI のデプロイの停止は対応済み。
- About 画面とトップページの「ソースコード」のリンクは、GitHub にある、公開中のビルドと同じ commit のソースを指す（AGPL 第 13 条。`src/fork/forkInfo.ts`）。
  公開する前に、その commit を push しておく。
- ロゴの PNG 4 点には、ライセンスも出所も書かれていない。公開するなら、独自のロゴに差し替えるか、上流の作者に確認する。
  `jack-rabbit*.png` は上流のロゴを改変したものなので、同じ確認が要る。
- wasm-bindgen を使う限り、`unicode-ident`（`Unicode-3.0` を含む）が wasm 側の依存に入る。Rust 側の許可リストには `Unicode-3.0` が要る。
- 秘密鍵での署名（`crates/signer`）には、純 Rust の `k256` を使う。`secp256k1` は、`secp256k1-sys` が `CC0-1.0` で許可リストに例外が要るので使わない。
  署名検証を Rust に移す場合も同じにする。

## 許可リスト

**npm**：上流の `scripts/checkLicense.mjs` のまま。
`MIT`、`ISC`、`Apache-2.0`、`0BSD`、`BSD-3-Clause`、`CC-BY-4.0`、`Unlicense`、`(MIT AND BSD-3-Clause)`。
commit のたびに pre-commit フックが照合する。

**Rust**：`MIT`、`Apache-2.0`、`ISC`、`BSD-3-Clause`、`0BSD`、`Unlicense`、`Zlib`、`Unicode-3.0`。
rust-crates.md の提案で、機械的に照合する仕組みはまだ無い。
依存を足すときは、`cargo tree -e normal,no-proc-macro --target wasm32-unknown-unknown --format "{p} [{l}]"` でリンクされるクレートのライセンスを見る。

2026-12-22 時点で wasm にリンクされるクレートは 37 個で、どれも許可リストに入る。
`wasm-bindgen`、`wasm-bindgen-shared`、`cfg-if` と、秘密鍵での署名のために足した RustCrypto のクレート（`k256`、`aes`、`cbc`、`base64ct`、`zeroize` と、その依存）は `MIT OR Apache-2.0` である。
`subtle` は `BSD-3-Clause`、`unicode-ident` は `(MIT OR Apache-2.0) AND Unicode-3.0` である。

## 未決事項

判断が要るもの。

| 事項                             | 現状                                                                                                           | 選択肢                                                           |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| フォークで足すコードのライセンス | `Cargo.toml` と `pyproject.toml` は AGPL-3.0-or-later にしてある                                               | 上流のコードを移植しないクレートは、MIT や Apache-2.0 にもできる |
| 名前とロゴ                       | 名前は「JackRabbit」で、非公式のフォークであることを画面に書いた。アイコンは上流の画像にサングラスを重ねた改変 | 公開の前に、上流の作者に確認するか、独自の画像にする             |
| 未使用の依存 `all`               | 上流のまま                                                                                                     | 削除する。上流にも報告できる                                     |

## フォークの作業として残っているもの

- About 画面の依存一覧への、wasm にリンクしたクレートと Rust 標準ライブラリの表示は対応済み（2026-12-22）。
  `scripts/rustLicenses.mjs` が `cargo tree` でリンクされるクレートを取り、本文をレジストリのソースから読んで、
  `scripts/generatePackageInfo.mjs` が npm の依存と同じ形で足す。公開ビルドでは取得できないと失敗する。
  cargo-about の導入（rust-crates.md の 4 節の提案）は見送り、許可リストとの機械的な照合はまだ無い。
- `scripts/generatePackageInfo.mjs` は、npm の依存 146 件のうち 19 件を一覧に載せず、21 件でライセンスファイルを拾えない（npm-dependencies.md の 1 節と 4 節）。
  上流にもある不具合で、修正を上流へ戻せる。
- nostr-wasm が内包する libsecp256k1、nostr-wasm、webln の許諾の表示は対応済み（2026-12-22）。
  `scripts/bundledNotices.mjs` が About 画面の依存一覧に補う。libsecp256k1 は upstream の COPYING の写しを出し、
  ライセンスファイルが無い nostr-wasm と webln は、`package.json` の宣言と MIT の標準の本文を出す。
  nostr-wasm の wasm に入っていると推定する Emscripten と libc のコードの表示は、まだ無い（npm-dependencies.md の 3 節）。

## 抜き取りで確認したこと

報告の一部を再実行して確認した。

- 先頭にライセンス表示を持つファイル 6 つのうち 5 つを、ファイルの先頭 8 行の検索で確認した。
  残る `src/utils/emojipack.ts` は、表示が 8 行目より後ろにあるので、この検索には掛からなかった。
- `src/components/modal/About.tsx:67`、`:73` と `src/pages/Hello.tsx:105` が上流の GitHub を指すこと。
- `all` と `@solidjs/meta` を import する箇所が `src/` に無いこと。
- `npm run checkLicense` が exit 0 で終わること。
- `cargo info` で、`secp256k1-sys` が `CC0-1.0`、`foldhash` が `Zlib`、`unicode-ident` が `(MIT OR Apache-2.0) AND Unicode-3.0`、`k256` が `Apache-2.0 OR MIT` であること。
- 今のクレートの `cargo tree` に `unicode-ident` が現れること。

件数の集計（146 件、19 件、21 件など）と、条文の解釈は再確認していない。

## 文書どうしの食い違い

- `src/index.css` の Midnight Blue テーマの由来の gist について、fork-obligations.md は「ライセンスは未確認」、npm-dependencies.md は「Creative Commons Public Domain Mark 1.0 と書かれていることを確認」としている。後者が新しい情報である。
- rust-crates.md の例にあるパス（`.tools/cargo`、`build/`、`crates/Cargo.toml`）は仮のものである。
  実際の構成は `.tools/`、`.build/`、ルートの `Cargo.toml` である。
