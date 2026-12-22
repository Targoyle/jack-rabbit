# npm 依存パッケージのライセンス棚卸し

調査日: 2026-12-21
対象: `package-lock.json`（commit e51b86c、lockfileVersion 3）
法的助言ではない。判断が分かれる点は「解釈」と明記する。
「確認」は実測、「推定」と「未確認」は文字どおりの意味で使う。

## 調査の方法

- lock: `package-lock.json` を node の一時スクリプトで集計した。主な情報源である。
- node_modules: 調査の途中で別 agent の `npm ci` が完了した。本番依存 146 件すべてが存在することを確認し、`package.json` とライセンスファイルの有無を読んだ。lock と各 `package.json` の `license` は 146 件すべて一致した。
- ビルド: リポジトリの外の一時フォルダに src などをコピーし、`node_modules` を junction で参照して `vite build --outDir <一時フォルダ>` を実行した。出力の sourcemap の `sources` から、バンドルに入ったパッケージを数えた。リポジトリには何も書いていない。
- Web 参照: npm registry、unpkg のファイル一覧、GitHub（nostr-wasm、webln、bitcoin-core/secp256k1、gist）、corsproxy.io のトップページ。プロジェクト名やユーザー情報は送っていない。

## 1. 本番依存の推移閉包

直接依存（`dependencies`）は 28 件で、MIT が 26 件、Apache-2.0 が 1 件（idb-keyval）、Unlicense が 1 件（nostr-tools）である。

| 数え方                                                                                 | 件数                |
| -------------------------------------------------------------------------------------- | ------------------- |
| lock で `dev: true` が付かないエントリ                                                 | 146                 |
| 直接依存 28 件から dependencies、optionalDependencies、peerDependencies をたどった閉包 | 146（上と同一集合） |
| `generatePackageInfo.mjs` と同じたどり方                                               | 127                 |
| `license-checker --production`（`checkLicense.mjs` の中身）                            | 143（自身を除く）   |

146 エントリは、異なる name@version で 143 件、異なる name で 136 件である。
同じバージョンが入れ子の別の位置に重複しているため、146 と 143 は一致しない。
`license-checker` の 143 件は、この 143 件と一致した（差分は自身のみ）。

lock の flag と閉包の食い違いは 1 件である。
`typescript@5.9.3` は `devOptional: true` で `dev: true` を持たず、i18next と nostr-tools の optional な peer dependency として閉包に入る。
この 1 件を除くと 145 件になる。バンドルには入らない（確認）。

`generatePackageInfo.mjs` は 146 件のうち 19 件を取りこぼす（確認）。
原因はコードの読解による。
トップレベルの `node_modules/<name>` だけを引くため、入れ子のバージョンを見ない。
name で重複を除くため、同名の別バージョンは先に見たものだけが載る。
トップレベルに同名の dev エントリがあると、そのパッケージを飛ばす。
peerDependencies と optionalDependencies をたどらない。

| 区分                         | 件数 | 該当                                                                                                                                                                                                                                  |
| ---------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 同名の別バージョンだけが載る | 10   | @noble/hashes の入れ子 5 件、@noble/curves 1.1.0、bech32 1.1.4、safe-buffer 5.1.2（2 件）、isarray 2.0.5                                                                                                                              |
| 名前ごと載らない             | 9    | emoji-regex 8.0.0、find-up 4.1.0、locate-path 5.0.0、p-locate 4.1.0、p-limit 2.3.0、undici-types 8.3.0（トップレベルの同名が dev）、path-exists 4.0.0 と p-try 2.2.0（入れ子の find-up 経由でしか届かない）、typescript 5.9.3（peer） |

19 件のうち、バンドルに入るのは 6 件である（@noble/hashes 1.3.1 と 1.3.2、isarray 2.0.5、safe-buffer 5.1.2 の 2 件、bech32 1.1.4）。6 件とも MIT である。

ライセンスごとの件数（確認）は、146 エントリで MIT 133、ISC 9、Apache-2.0 2、Unlicense 1、(MIT AND BSD-3-Clause) 1 である。
`generatePackageInfo.mjs` の対象 127 件では、MIT 115、ISC 9、Apache-2.0 1、Unlicense 1、(MIT AND BSD-3-Clause) 1 である。

実際にバンドルへ入るのは 96 ディレクトリである（確認、sourcemap の `sources` による）。
内訳は、本番閉包の 92 件と、dev 扱いの 4 件（4 章）である。
本番閉包のうち 54 件はバンドルに入らない（qrcode の CLI 用の依存、型定義、tailwindcss、typescript など）。

## 2. 例外の一覧

許可リスト外のライセンス: 本番依存に 0 件（確認）。`checkLicense.mjs` を実行すると exit 0 だった。
`license` フィールドが無いもの: 本番依存に 0 件。全体では 2 件あり、どちらも dev である（5 章）。
複合式: 本番依存に 1 件（`sha.js`）。OR を含む式は無い。

| パッケージ                                                                                                                               | ライセンス             | 入る経路                              | バンドル |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------- | -------- |
| sha.js 2.4.12                                                                                                                            | (MIT AND BSD-3-Clause) | bolt11 → create-hash                  | 入る     |
| nostr-tools 2.10.1                                                                                                                       | Unlicense              | 直接                                  | 入る     |
| idb-keyval 6.3.0                                                                                                                         | Apache-2.0             | 直接                                  | 入る     |
| typescript 5.9.3                                                                                                                         | Apache-2.0             | i18next、nostr-tools（optional peer） | 入らない |
| inherits 2.0.4、minimalistic-assert 1.0.1                                                                                                | ISC                    | bolt11                                | 入る     |
| yargs-parser 18.1.3、y18n 4.0.3、which-module 2.0.1、set-blocking 2.0.0、require-main-filename 2.0.0、get-caller-file 2.0.5、cliui 6.0.0 | ISC                    | qrcode → yargs                        | 入らない |

許可リストは、`sha.js` のために `(MIT AND BSD-3-Clause)` を名指しで入れている。

## 3. AGPL-3.0-or-later の成果物に同梱してよいか

一般論（解釈）: MIT、ISC、BSD-3-Clause、Unlicense、Apache-2.0 は、GPLv3 系と互換とされる。
Apache-2.0 は GPLv2 とは非互換だが、GPLv3 と AGPLv3 とは互換とされる。
jack-rabbit は AGPL-3.0-or-later なので、本番閉包の 146 件は同梱を妨げない。
今回 FSF の互換性一覧そのものは読んでいない。
実際の義務は、著作権表示とライセンス文の保持である。
Apache-2.0 の idb-keyval には NOTICE が無い（確認）。

### nostr-wasm 0.1.0（MIT）

- 確認: tarball の 20 ファイルに LICENSE も NOTICE も無い。upstream の GitHub にも LICENSE が無い（API の license 取得が 404）。`package.json` の `license: "MIT"` と `author: fiatjaf` だけが根拠である。
- 確認: wasm は 217,781 バイトで、`dist/main.js`（290,601 バイト）に base64 で埋め込まれる。ビルドでは `usePool` のチャンク（303.84 kB）に入る。
- 確認: wasm は strip 済みで、name と producers のセクションも、Copyright、musl、emscripten の文字列も無い。export は 15、import は 6 である。
- 確認（upstream の README と Containerfile）: 中身は libsecp256k1 の Schnorr 署名と extrakeys のモジュール、SHA-256 で、Emscripten でビルドされている。libsecp256k1 は git submodule で、Containerfile が SHA-256 関数の `static` を外す sed を当てている。
- 確認: libsecp256k1 は MIT で、著作権者は Pieter Wuille（2013）である（COPYING）。
- 未確認: wasm に Emscripten ランタイムや libc 由来のコードが入っているか。strip 済みで、文字列から判断できなかった。
  Containerfile は `_malloc` と `_free` を export しているので、allocator などが入っていると推定する（2026-12-22）。
  `emscripten/emsdk` のタグが指定されておらず、バージョンが分からないので、この分の表示は足していない。
- 確認（2026-12-22）: npm に公開された commit（`gitHead` の 8c65c3e）は upstream の master の先頭と同じで、そこにもライセンスファイルは無い。
- 確認（2026-12-22）: libsecp256k1 の submodule が指すのは bitcoin-core/secp256k1 の 77af1da9f631fa622fb5b5895fd27be431432368 である。v0.4.0 より後、v0.4.1 より前の commit にあたる。
- 解釈: MIT なので同梱はできる。MIT の条件が wasm のようなバイナリ形式にも及ぶかは判断が分かれるが、安全側に倒して表示する。
- 対応（2026-12-22）: 下の「About 画面に補う表示」のとおり、nostr-wasm と libsecp256k1 の表示を About に出す。
  それまでは、nostr-wasm の README がライセンス全文の欄に出ていて、libsecp256k1 は一覧に無かった。
- 未確認: libsecp256k1 の各ソースファイルの先頭にある著作権表示は確認していない。表示するのは COPYING だけである。

### emoji-mart 5.6.0（MIT）

- 確認: LICENSE がある。バンドルに入る。Picker の `set` の既定は `native` で、画像のスプライトは使わない。
- 確認: 絵文字のデータは npm からではなく、実行時に `https://cdn.jsdelivr.net/npm/@emoji-mart/data` から取得する（`src/components/useEmojiPicker.tsx`）。現在の最新は 1.2.1 で、`license` は MIT である。
- 未確認: `@emoji-mart/data` が元にしている Unicode、emoji-datasource、emojilib のライセンス表示。
- 解釈: データは配布物に入らないため、同梱の問題は生じにくい。

### heroicons 2.2.0（MIT）

- 確認: LICENSE がある。`src` が 41 種類の SVG を import し、`vite-plugin-solid-svg` を経由して JS に埋め込まれる。
- 解釈: 同梱できる。MIT の表示は `packageInfo.json` に載る。

### webln 0.3.2（MIT）

- 確認: tarball にも upstream（joule-labs/webln）のルートにも LICENSE が無く、README にもライセンスの記述が無い。`package.json` に `author` も無い。
- 確認: 依存の `@types/chrome` 0.0.74、`@types/filesystem`、`@types/filewriter` は MIT で、型だけなのでバンドルに入らない。
- 解釈: 著作権者が分からず、`license: "MIT"` の宣言だけが根拠である。同梱はできるが、許諾文の根拠が薄いことは書き留めておく。
- 対応（2026-12-22）: README の代わりに、下の「About 画面に補う表示」のとおり、宣言と MIT の標準の本文を出す。

### About 画面に補う表示

`scripts/bundledNotices.mjs` が、`generatePackageInfo.mjs` の一覧に次の表示を補う。

| エントリ     | 出す内容                                                                                                      | 本文の出所                                                                     |
| ------------ | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| nostr-wasm   | ライセンスファイルが無いこと、`package.json` の宣言と author の名前、MIT の標準の本文                         | `scripts/licenses/spdx-MIT.txt`（spdx/license-list-data v3.29.0 の写し）       |
| webln        | 同上（author の宣言は無い）                                                                                   | 同上                                                                           |
| libsecp256k1 | nostr-wasm の wasm にコンパイルされて入っていること、upstream の URL、COPYING の全文（nostr-wasm の次に並ぶ） | `scripts/licenses/libsecp256k1-COPYING.txt`（上の commit の `COPYING` の写し） |

- nostr-wasm と webln の MIT の本文は、パッケージが配っている文ではない。年と著作権者は宣言されていないので、`<year> <copyright holders>` のままにしてある。
- MIT は許可リストにある。
- 依存のバージョンが上の 2 つと変わると、一覧の生成が失敗する。表示と submodule の commit を見直してから、`bundledNotices.mjs` を修正する。

### bolt11 1.4.1 と推移依存（MIT）

- 確認: bolt11 自身を含む 68 エントリのうち 63 がバンドルに入る。ライセンスはすべて MIT、ISC、(MIT AND BSD-3-Clause) である。
- 確認: bitcoinjs-lib 6.1.7、elliptic 6.6.1、bn.js 4.12.5、sha.js 2.4.12 などが入る。`secp256k1` 4.0.4 は install script を持つネイティブアドオンだが、`node-gyp-build` と `node-addon-api` はバンドルに入らない。
- 確認: elliptic、hash.js、hmac-drbg、brorand、minimalistic-crypto-utils には LICENSE が無い（4 章）。
- 解釈: 同梱できる。

### all 0.0.0（MIT）

- 確認: dominictarr の "callback when all callbacks have fired" である。npm に 0.0.0 しか無く、公開は 2012-11-28、依存は無い。最上位の maintainers は `nopersonsmodules` である。
- 確認: `src/` にも設定ファイルにも import や require が無い。`"all"` という文字列は、`.prettierrc` の `trailingComma` と、`package.json` の nyc 設定の `all: true` だけに現れる。バンドルにも入らない。
- 確認: `git log -S` では、upstream の commit f60a2dc（2026-01-21、`build(deps): update dependencies`）で `package.json` に入った。
- 推定: 誤って追加された依存である。ライセンス上の問題は無いが、使っていないので削除候補である。
- 補足: `@solidjs/meta` 0.29.4 も直接依存だが、`src/` に import が無く、バンドルにも入らない（確認）。

### ua-parser-js 1.0.41（MIT）

- 確認: 2.0.0 は `AGPL-3.0-or-later` である（registry）。`package.json` の範囲 `^1.0.41` は 2.x を許さない。

## 4. `generatePackageInfo.mjs` の取りこぼし

`getLicense` の候補は、`LICENSE`、`LICENCE*`、`COPYING`、`LICENSE-MIT`、`LICENSE-MIT.txt`、`license`、`README`、`README.md` である。
`LICENCE*` は glob ではなくリテラルのファイル名として読まれるので、常に失敗する（確認、コード読解）。

大文字小文字を区別しない環境（Windows、macOS）で、LICENSE 系のファイルを拾えず README にフォールバックするものは、146 件中 21 件、対象 127 件中 20 件である（確認、ファイル一覧による）。
ファイル名が想定と違うものが 12 件ある。

- `LICENSE.txt`: yargs-parser、set-blocking、require-main-filename、cliui、typescript
- `LICENSE.md`: get-caller-file、dijkstrajs、node-addon-api、base-x
- `license.md`: ua-parser-js、process-nextick-args
- `LICENCE`: idb-keyval

LICENSE ファイルが無いものが 9 件ある。
README に MIT 全文があるのは、elliptic、hash.js、hmac-drbg、brorand、minimalistic-crypto-utils、isarray 1.0.0 である。
README にライセンスの記述が無いのは、webln、nostr-wasm、@solidjs/meta である。
このうち webln と nostr-wasm は、3 節の表示で補った。@solidjs/meta は補っていない（バンドルに入らない）。

大文字小文字を区別する環境（Linux の CI など）でも、同じ 21 件が LICENSE 以外になる（推定。実行はしていない）。
ua-parser-js と process-nextick-args は README が `readme.md` で、`README.md` に一致せず、`licenseText` が `undefined` になる。

そのほかの問題:

- `.catch(async () => JSON.stringify(...))` が値を返すので、末尾の「license file is not found」の警告に到達しない。取りこぼしは黙って通る。
- `packageInfo.license` に optional chaining が無い。`node_modules` が無いと `getPackageInfo` が `undefined` を返し、TypeError で止まる。`dev`、`build`、`serve` はすべて先頭でこれを実行する。
- バンドルに入るのに `packageInfo.json` に載らないものが、1 章の 6 件のほかに、dev 扱いで 4 件ある。
- `vite-plugin-node-polyfills` 0.28.0（MIT）の `shims/buffer` には buffer、base64-js、ieee754（BSD-3-Clause）が、`shims/process` には process が事前にバンドルされている。
- ほかの 3 件は `events` 3.3.0、`stream-browserify` 3.0.0、`readable-stream` 3.6.2 で、いずれも MIT である。
- 確認: ビルド出力の JS から、ieee754 の `/*! ... BSD-3-Clause ... */` のバナーは消えている。CSS の tailwindcss の `/*! ... MIT License ... */` は残っている。

## 5. 開発依存の概要

dev のみのエントリは 598 件（異なる name@version で 584 件、異なる name で 541 件）である。
ライセンスごとの件数は、MIT 468、ISC 39、MPL-2.0 25、Apache-2.0 23、BSD-2-Clause 18、CC0-1.0 6、BSD-3-Clause 6、BlueOak-1.0.0 3、MIT-0 2、license フィールドなし 2 である。
Python-2.0、CC-BY-4.0、(MIT AND Zlib)、CC-BY-3.0、(MIT AND CC-BY-3.0)、0BSD は各 1 件である。
GPL、LGPL、AGPL は 0 件である（確認）。

注意が要るもの:

- MPL-2.0 の 25 件は、lightningcss（2 バージョン、本体と optional の各 platform 向け 11 件ずつで 24 件）と axe-core である。lightningcss は CSS の変換に使われ、出力の CSS に lightningcss のコードは入らない（解釈）。MPL-2.0 はファイル単位のコピーレフトで、改変して配布するときだけ問題になる。
- 生成物にコードが混ざる dev 依存は、4 章の 4 件である。いずれも MIT か BSD-3-Clause で、義務は表示の保持である。
- license フィールドが無い 2 件は console-browserify 1.2.0 と querystring-es3 0.2.1 で、どちらも `licenses` 配列に MIT がある。バンドルには入らない（確認）。
- caniuse-lite（CC-BY-4.0）、spdx-exceptions（CC-BY-3.0）、spdx-ranges（MIT AND CC-BY-3.0）は、データと lint 用で、配布物に入らない（解釈）。

## 6. 外部スクリプトと実行時の外部リソース

| 参照先                                  | 場所                                                             | 読み込まれる時                                                       | 書き留める点                                                                                                                                              |
| --------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `platform.twitter.com/widgets.js`       | `src/fork/twitterWidgets.ts`（上流では `index.html` の 25 行目） | X の投稿の埋め込みを最初に表示する時（上流では全ページの読み込み時） | X 社の提供で OSS ではない（規約の本文は未確認）。アプリと同一オリジンで実行される。内容が可変で SRI は実用上付けられず、アクセス情報が X 社に渡る（解釈） |
| `cdn.jsdelivr.net/npm/@emoji-mart/data` | `useEmojiPicker.tsx` の 38 行目                                  | 絵文字ピッカーを開いた時                                             | バージョン未固定（latest）。データは MIT。IP が jsDelivr に渡る                                                                                           |
| `corsproxy.io`                          | `src/utils/ogp.ts` の 90 行目                                    | `directAccessHosts` 以外の URL の OGP 取得時                         | 利用者が見る URL が第三者に渡る。トップページの記述は、無料枠が開発用で、本番ドメインには有料プランが要る、という趣旨である（規約全文は未確認）           |
| `youtube-nocookie.com/embed`            | `PreviewedLink.tsx`                                              | YouTube の URL の表示時                                              | 埋め込みは YouTube の規約の対象（本文は未確認）                                                                                                           |
| 画像のアップロード先 6 つ               | `src/utils/imageUpload.ts` のプリセット                          | 利用者が選んだ時                                                     | nostr.build、nostrcheck.me、files.sovbit.host、nostpic.com、void.cat、yabu.me。規約は利用者とサービスの間にある                                           |

解釈: widgets.js と CDN のデータは、配布物に同梱されず、利用者のブラウザが取得する。同梱ライセンスの問題は生じにくい。
解釈: corsproxy.io の無料枠が本番で使えるかは、運用方針を決めてから規約を読む必要がある。

npm 以外の由来で、書き留めておくもの:

- `src/utils/emojipack.ts` は先頭に Unlicense の全文がある。README の「他の FLOSS ライセンスのファイルは先頭にライセンス文を持つ」という規定に沿っている。
- `src/types/nostr.d.ts` は、CC0-1.0 の gist 由来とコメントにある。
- `src/index.css` の Midnight Blue テーマは kaosf の gist 由来で、gist に Creative Commons Public Domain Mark 1.0 と書かれている（確認）。
- `index.html` の `twitter:creator`（@syusui-s）、`og:url`、`og:image`（rabbit.syusui.net）と、`manifest.json` の名前とアイコンは upstream のものである。ライセンスではなく名称の問題として、フォークでは差し替えが要る。
- `public/images/*.png` の 4 枚は、ライセンスの表記を README に見つけられなかった。画像は先頭にライセンス文を書けないので、AGPL とみなす規定が成り立つかは未確認である。upstream の作者への確認が要る。

## 対応の候補

1. `all` を削除する。`@solidjs/meta` も使っていなければ削除する。
2. `generatePackageInfo.mjs` を修正する。`LICENCE*` の glob、`.txt` と `.md` の拡張子、入れ子のバージョン、バンドルに入る dev 依存、`node_modules` が無い場合の失敗を扱う。
3. nostr-wasm、webln、libsecp256k1 の許諾文を About に補う。対応済み（2026-12-22、3 節）。
4. `widgets.js`、corsproxy.io、jsDelivr の扱いを決める（自前ホスト、バージョン固定、同意の取得など）。
