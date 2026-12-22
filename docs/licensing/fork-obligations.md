# jack-rabbit がフォークとして負う義務（ライセンス調査）

調査日は 2026-12-21、対象は上流 syusui-s/rabbit の e51b86c である。
これは法的助言ではない。
「原文」は LICENSE や各ファイルで確認できた事実、「解釈」は調査者の読みであり、判断が分かれうる。
npm 依存と Rust クレートのライセンスは別の調査の対象で、ここでは扱わない。

## 1. 別ライセンスのファイル

原文: README.md:19-21 は、別の FLOSS ライセンスのファイルは先頭にライセンス文を持ち、持たないファイルは AGPL とみなすと定めている。
`git ls-files` の全ファイル（PNG、package-lock.json、LICENSE を除く）の先頭 15 行と、`src/` 全体のライセンス関連語を検索した結果は次のとおり。

| ファイル                                 | 先頭の表示                                     | AGPL-3.0-or-later の成果物に含めてよいか                                  |
| ---------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------- |
| `scripts/checkSecrets.mjs:1-7`           | CC0 1.0                                        | 可（FSF の一覧 #CC0 で GPL 互換）、開発時の検査用でビルド出力には入らない |
| `src/types/nostr.d.ts:1-2`               | 元コードが CC0-1.0 と記述（上流の作者の gist） | 可、型宣言のみでビルド出力には残らない                                    |
| `src/utils/batch/BatchExecutor.ts:1-23`  | MIT、Copyright (c) 2023 Syusui Moyatani        | 可（#Expat）、著作権表示と許諾文を残すことが条件                          |
| `src/utils/batch/ObservableTask.ts:1-23` | 同上                                           | 同上                                                                      |
| `src/utils/batch/nextId.ts:1-23`         | 同上                                           | 同上                                                                      |
| `src/utils/emojipack.ts:1-26`            | The Unlicense                                  | 可（#Unlicense）                                                          |
| `LICENSE:1-6`                            | AGPL v3 本文（本文の改変は不可）               | 本文として同梱し、改変しない                                              |

上の 6 ファイル以外に、先頭にライセンス表示や著作権表示を持つファイルは見つからなかった。
全体の著作権表示は README.md:15 にある。

出所を示すコメントはあるが、ライセンス表示のない箇所が 3 つある。

- `src/index.css:96`: Midnight Blue テーマの配色値が第三者の gist 由来と読める。
  gist のライセンスは未確認であり、色の数値の列なので著作物性は低いと考えるが（解釈）、断定はできない。
- `src/components/useEmojiPicker.tsx:8`: emoji-mart の型定義を写したと読める。
  emoji-mart のライセンスは npm 側の調査に委ねる。
- `src/utils/url.ts:138`: twimg の URL 規則の参照元（Qiita の記事）で、短い正規表現なので手法の参照と読める（解釈）。

解釈: MIT、Unlicense、CC0 はどれも GPLv3 互換なので、これらのファイルは AGPL の成果物に含められる。
ただし第 5 条 c（LICENSE:210-216）により、成果物全体は AGPL で頒布することになる。
ヘッダーを消すと README.md:21 の規則で AGPL 扱いに変わるので、ヘッダーは残す。
MIT のファイルを Rust に移植する場合も、移植物に MIT の著作権表示と許諾文を残す必要がある。

## 2. 画像などのアセット

原文: `public/images/` の PNG 4 点（rabbit_256、rabbit_app_256、rabbit_app_1280、rabbit_muted_256）について、ライセンスや出所の記述はリポジトリ内に無い。
README、CONTRIBUTING、DEVELOPMENT、manifest.json のいずれにも記述は無い。
PNG に埋め込まれたテキストは `Software: www.inkscape.org` だけで、作者やライセンスの情報は無い。
元の SVG は現在のツリーにも git の履歴にも無い。
git の履歴では、4 点とも上流の作者が 2023-04-22（2544cb8）から 2024-01-06（357e337）にかけて追加している。
UI のアイコン（`heroicons`）は npm 依存なので、ここでは扱わない。

フォークがそのまま使う場合に不確かな点:

- README.md:21 を文字どおり適用すれば、ヘッダーを持てない PNG も AGPL 扱いになるが、作者がロゴを AGPL で出す意図だったかは書かれていない。
- AGPL のソースは「改変に好ましい形式」（LICENSE:102-103）であり、ロゴの場合は SVG がそれにあたると考えられるが、SVG は公開されていない（解釈）。
- 著作権の許諾があっても、名前と組み合わせて使えば上流が提供していると誤認させるおそれが残り、商標としての保護の有無は未確認である。

解釈: 独自のロゴに差し替えるのが確実であり、そのまま使うなら上流の作者に許諾を得るのが望ましい。

## 3. AGPL-3.0-or-later のフォークが負う義務

### 3.1 義務が生じる時点

原文: 「convey」は他者が複製を得られるようにする伝播であり、複製を渡さないネットワーク越しのやり取りは含まない（LICENSE:87-89）。
原文: convey しない範囲では、作成、実行、伝播を条件なしに認める（第 2 条、LICENSE:152-154）。
原文: 改変したプログラムをネットワーク越しに使わせる場合は、第 13 条が別に義務を課す（LICENSE:542-548）。
解釈: ローカルでの作業や、自分だけが使う非公開リポジトリへの push は、義務の対象外と読める。
解釈: 公開リポジトリへの push はソースの convey にあたり、第 4 条と第 5 条がかかる。
解釈: Web へのデプロイは、ビルドした JS と wasm を利用者のブラウザに複製として渡すので、第 6 条のオブジェクトコードの convey にもあたると読める。
第 13 条と第 6 条のどちらを根拠にしても、フォーク自身のソースを提供する必要がある点は変わらない。

### 3.2 改変した旨と日付（第 5 条 a）

原文: 作品は、改変した旨と関連する日付を述べる目立つ表示を持たなければならない（LICENSE:202-203）。
原文: GPLv2 の第 2 条 a は「改変したファイル」に表示を求めていたが、v3 の第 5 条 a は「作品」に求める（https://www.gnu.org/licenses/old-licenses/gpl-2.0.html）。
解釈: ファイルごとではなく、作品全体に一か所あれば足りると読むのが一般的である。
置き場所の案は次の 2 つで、両方に書くのが確実である。

- `README.md` の冒頭に、「syusui-s/rabbit の e51b86c を 2026-12-21 にフォークして改変したもの」と上流の URL を書く。
- About 画面（`src/components/modal/About.tsx:53-61` の近く）に同じ趣旨と、ビルドした commit を出す。
  commit は `VITE_COMMIT`（About.tsx:36、ci.yml:43）としてすでに埋め込まれている。
  大きく書き換えたファイルの先頭に一行足すことは義務ではないが、追跡しやすくなる。

### 3.3 著作権表示とライセンス表示の維持（第 4 条、第 5 条 b、第 5 条 d）

原文: 著作権表示、このライセンスが適用される旨の表示、無保証の表示を残し、受け取る人にライセンス本文を渡す（LICENSE:185-191）。
原文: 作品はこのライセンスで出す旨の目立つ表示を持つ（LICENSE:205-208）。
原文: 対話的な UI は「Appropriate Legal Notices」を表示しなければならない（LICENSE:218-221）。
その中身は、著作権表示、無保証であること、このライセンスで頒布できること、ライセンス本文の読み方である（LICENSE:91-98）。
上流は About 画面でこれを満たしていると読める（解釈）。

- 著作権表示: About.tsx:82-96、Hello.tsx:89-101、README.md:15。
- 無保証とライセンスの告知: About.tsx:99-101 が `about.agplText`（src/locales/en.ts:273-285、ja.ts:269-281）を表示する。
- ライセンス本文: About.tsx:109-111 が LICENSE の全文を表示する（scripts/generatePackageInfo.mjs:70、78 が `public/packageInfo.json` に書き込む）。
- About へは、サイドバーのロゴのボタン（src/components/SideBar.tsx:328-334）から入れる。
  フォークがやること:
- 上流の著作権表示は消さずに残し、フォークの著作権表示を一行足す。
- 上流の作者へのリンク（Hello.tsx:91、About.tsx:38 と 86 のプロフィール）は帰属表示なので残す。
- `LICENSE` は改変せず、`package.json:5` の `AGPL-3.0-or-later` もそのままにする。
  原文: 上流は第 7 条の追加条項を置いていない（README.md:13-51 にも LICENSE にも追加の記述は見当たらない）。
  解釈: 第 14 条（LICENSE:568-575）の「or later」を自分の改変部分について「only」に狭められるという読みが多いが、上流へ戻すときの妨げになるので残すのがよい。

### 3.4 ネットワーク越しの利用者へのソース提供（第 13 条、第 6 条 d）

原文: 改変したバージョンは、ネットワーク越しのすべての利用者に、そのバージョンの Corresponding Source を無償で受け取る機会を目立つ形で提供しなければならない（LICENSE:542-548）。
原文: Corresponding Source は、オブジェクトコードを生成、インストール、実行し、作品を改変するのに要るすべてのソースで、それらを制御するスクリプトを含む（LICENSE:122-125）。
原文: 無改変で使う汎用ツールや、一般に入手できる自由なプログラムは含まない（LICENSE:125-128）。
原文: 第 6 条 d では、オブジェクトコードの隣にソースの場所を明示し、必要な期間ソースを入手できる状態に保つ（LICENSE:268-274）。
現在の画面がソースの場所をどう示しているか:

- `src/components/modal/About.tsx:73` の「ソースコード」ボタン（ラベルは en.ts:271、ja.ts:267）は `https://github.com/syusui-s/rabbit` に向く。
- `src/pages/Hello.tsx:105` の「GitHub」リンクも同じ URL に向く。
- どちらも上流のリポジトリの先頭を指し、デプロイ中の commit とは結び付いていない。
  解釈: フォークをこのままデプロイすると、2 か所とも上流のソースを指すだけで、フォークの Corresponding Source を示さないので第 13 条を満たさない。
  公開デプロイ前に書き換える箇所:
- `src/components/modal/About.tsx:73`: フォークのリポジトリへ向け、`VITE_COMMIT` を使って `/tree/<commit>` まで指すのが望ましい。
  2026-12-22 に、リンクはリポジトリのトップ（`https://github.com/Targoyle/jack-rabbit`）に向けると決めた。
  動いている commit は About の名前の横に表示し、公開する前にその commit を push するので、利用者は対応するソースをリポジトリから取得できる。
- `src/pages/Hello.tsx:105`: 同上。
- `src/components/modal/About.tsx:67`: バグ報告先をフォークの Issues へ向ける。
- `src/components/modal/About.tsx:82-96`、`src/pages/Hello.tsx:89-101`: フォークの著作権表示を足す。
- `src/components/modal/About.tsx:113-126`: 依存一覧は `scripts/generatePackageInfo.mjs:39-62` が npm の package-lock.json だけから作るので、wasm に組み込むクレートの表示を足す（内容はクレート側の調査に委ねる）。
- `src/locales/en.ts:271`、`ja.ts:267`: ラベルは流用できるが、「jack-rabbit のソースコード」のように区別するとよい。
  解釈: Corresponding Source には、Rust のソース、Cargo.toml と Cargo.lock、rust-toolchain.toml、SIMD、Relaxed SIMD、スレッドを有効にするビルドフラグ、wasm を生成するスクリプト、ビルド中に実行する uv の Python スクリプトとそのロックファイルを含めるべきと考える。
  `rustc`、`wasm-bindgen`、`uv` などを無改変で使う場合、それら自体は含めなくてよい（LICENSE:125-128）。
  `vite.config.ts:27` で source map を出力しているが、ビルドスクリプトや Rust のソースを含まないので、Corresponding Source の代わりにはならない（解釈）。

### 3.5 フォークが足すコードのライセンス

原文: 作品全体を、受け取るすべての人にこのライセンスで許諾しなければならない（LICENSE:210-216）。
原文: 結合して大きなプログラムを成さない独立した作品の集まり（aggregate）には、このライセンスは及ばない（LICENSE:223-231）。
原文: FSF は Expat（MIT）、CC0、Unlicense を GPL 互換、Apache-2.0 を GPLv3 互換としている（https://www.gnu.org/licenses/license-list.html の #Expat、#apache2、#CC0、#Unlicense）。
場合ごとの解釈:

- wasm として同じ成果物に静的に組み込む Rust クレート: 成果物全体は AGPL-3.0-or-later で頒布する。
  クレートのソース自体には、上流の `src/utils/batch/` と同じく、GPLv3 互換の緩いライセンス（MIT、Apache-2.0、その二重ライセンス）を付けられる。
- 上流の AGPL のファイル（ヘッダーの無いファイル）のロジックを Rust に移植したクレート: 上流の二次的著作物とみなされうるので、AGPL-3.0-or-later にそろえる。
  移植元が MIT、Unlicense、CC0 のファイルなら、その条件に従えば緩いライセンスにできる。
- 上流のコードを参照せずに書いた汎用ライブラリを、別のクレートとして単独で公開する場合: 作者がライセンスを選べるが、どこまでが「参照せず」かは判断が分かれる。
- ビルド中に実行する Python スクリプト（コード生成や wasm ビルドの制御）: Corresponding Source の一部なので公開リポジトリに含め、AGPL か GPLv3 互換の緩いライセンスにする。
- 開発時にだけ使い成果物を生成しない Python ツール（ベンチマーク、静的検査、レポート生成）: 成果物の一部ではなく、別の作品として任意のライセンスにできる。
  同じリポジトリに置くなら、ファイル先頭かディレクトリの LICENSE でライセンスを明示する。
- ヘッダーの無い既存スクリプト（`scripts/generatePackageInfo.mjs` など）を改変したものは、AGPL のままである。
- AI に生成させたコードの著作権の扱いは国や事例で判断が分かれており、ここでは評価していない。

### 3.6 上流へ変更を戻す条件

原文: CONTRIBUTING.md:23-25（日本語は 36-38）は、Rabbit は AGPL 3.0（or later）で許諾され、PR を作った時点で貢献がそのライセンスで許諾されることに同意したとみなす、と定める。
原文: CLA や DCO の署名は求めていない（CONTRIBUTING.md 全体）。
原文: PR はテンプレート（`.github/PULL_REQUEST_TEMPLATE/`）に沿って書く（CONTRIBUTING.md:21）。
解釈: フォークで MIT や Apache-2.0 にしたコードも、自分が著作権者であれば AGPL で上流へ出せる。
解釈: 第三者のコードを含む変更は、元の表示を残せば出せるが、受け入れるかは技術判断を含めて上流次第である。
不明: MIT のファイル（`src/utils/batch/`）を改変した PR がどちらのライセンスで受け入れられるかは、CONTRIBUTING.md に書かれていない。

## 4. 名前と見た目で誤認を招く箇所

原文: AGPL v3 は商標の許諾を定めておらず、第 7 条 e（LICENSE:367-368）で商標の許諾を拒む条項を足せるが、上流は足していない。
「Rabbit」が商標登録されているかは調べておらず、不明である。
解釈: 著作権の許諾とは別に、同じ名前とロゴを使うと上流が提供していると誤認させるおそれがある。
「jack-rabbit」も「rabbit」を含むので、非公式のフォークである旨を明記するのがよい。

| 箇所                                                                                                                        | 内容                                                                  | 期限       |
| --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ---------- |
| `.github/workflows/ci.yml:44-46`                                                                                            | CNAME に `rabbit.syusui.net` を書く                                   | push 前    |
| `.github/workflows/ci.yml:3-5`、`49-54`                                                                                     | すべての push で CI を走らせ、main では GitHub Pages にデプロイする   | push 前    |
| `package.json:2`                                                                                                            | `name` が `rabbit`                                                    | push 前    |
| `README.md:1`、`3`、`9`                                                                                                     | 名前、説明、上流のデプロイ先 URL                                      | push 前    |
| `CONTRIBUTING.md:5`、`13`、`30`、`41`                                                                                       | 上流の Issues と貢献者ページへのリンク                                | push 前    |
| `.github/ISSUE_TEMPLATE/*.md:6`（4 ファイル）                                                                               | 担当者が上流の作者                                                    | push 前    |
| `index.html:8`                                                                                                              | `twitter:creator` が上流の作者                                        | デプロイ前 |
| `index.html:9`、`11`、`14`                                                                                                  | `twitter:image`、`og:url`、`og:image` が上流のドメイン                | デプロイ前 |
| `index.html:12`、`17`、`18`                                                                                                 | `og:title`「🐰rabbit」、favicon が上流のロゴ、`<title>Rabbit`         | デプロイ前 |
| `public/manifest.json:3-4`、`8`、`11`、`16`                                                                                 | アプリ名「Rabbit」、説明、上流のロゴ                                  | デプロイ前 |
| `public/404.html:6`                                                                                                         | `<title>Rabbit`                                                       | デプロイ前 |
| `src/pages/Hello.tsx:56-58`                                                                                                 | 上流のロゴ、「Rabbit」、「Rabbit is a Web client for Nostr.」         | デプロイ前 |
| `src/components/modal/About.tsx:51`、`54`                                                                                   | 上流のロゴ、「Rabbit」                                                | デプロイ前 |
| `src/components/SideBar.tsx:331-332`、`src/core/colorThemes.ts:15,22,29,36,43`                                              | テーマごとの上流のロゴ、alt「About rabbit」                           | デプロイ前 |
| `src/locales/en.ts:289-294`、`ja.ts:285-290`                                                                                | 「Rabbit は新しいドメインに移りました」（どこからも参照されていない） | 望ましい   |
| `src/core/useConfig.ts:171`、`src/hooks/usePersistStatus.ts:34`、`src/components/modal/config/profile/BackupSection.tsx:21` | localStorage のキーとバックアップのファイル名に Rabbit                | 望ましい   |

テストの中の上流の URL（`*.test.ts`）は入力データなので、変える必要はない。

この表は上流の `e51b86c` について書いたもので、行番号も当時のもの。
2026-12-21 に、期限が「push 前」の行をすべて書き換え、5 節の「公開前に必須」を済ませた。
2026-12-21 に、期限が「デプロイ前」の行の名前、アイコン、リンク共有の情報を JackRabbit のものに変えた。
5 節の「公開デプロイ前に必須」は、次のとおり対応した。

- 1、5：GitHub にある、ビルドした commit のソースへリンクする（`src/fork/forkInfo.ts`）。公開する前に、その commit を push しておく。
- 2：フォークの報告先がまだ無いので、バグ報告のボタンを消した。
- 3、4：著作権の表示と、非公式の改変版である旨を、トップページと About 画面に足した。
- 6：2026-12-22 に対応した。公開ビルドは wasm の全階層を含め、About の依存一覧に
  リンクしたクレートと Rust 標準ライブラリの表示を出す（`scripts/rustLicenses.mjs`）。
- 7：ロゴは上流の画像の改変で、上流の作者の許諾は得ていない。

## 5. フォークが今すぐやるべきこと

### 公開前に必須（公開リポジトリへの push の前）

1. `README.md` の冒頭に、上流の URL、e51b86c、2026-12-21 を含む改変の表示を書き、README.md:13-51 のライセンス節は残す（第 5 条 a、第 5 条 b）。
2. `LICENSE`、`package.json:5`、1 節の表の 6 ファイルのヘッダーをそのまま残す（第 4 条）。
3. `.github/workflows/ci.yml:44-54` の CNAME とデプロイを消すか、フォーク用に書き換える。
   Actions が有効なリポジトリの main に push すると、上流のドメイン名を CNAME に書いたまま Pages へデプロイしようとする。
4. 4 節の表で期限が「push 前」の行を書き換える。

### 公開デプロイ前に必須

1. About.tsx:73 と Hello.tsx:105 のソースのリンクを、フォークのリポジトリに向ける。デプロイした commit を About に表示し、デプロイの前に push する（第 13 条、第 6 条 d）。
2. About.tsx:67 のバグ報告先をフォークに向ける。
3. About.tsx:82-96 と Hello.tsx:89-101 に、上流の表示を残したままフォークの著作権表示を足す（第 5 条 d）。
4. About 画面にフォークの名前と改変の表示を出す（第 5 条 a）。
5. Corresponding Source（Rust のソース、Cargo.lock、ツールチェーン、ビルドフラグ、ビルド中に実行する Python スクリプト）を、デプロイと同じ commit で公開リポジトリに置く。
6. About の依存一覧に、wasm に組み込んだクレートのライセンスを足す（About.tsx:113-126、generatePackageInfo.mjs:39-62）。
7. 4 節の表で期限が「デプロイ前」の名前、メタデータ、ロゴを差し替え、ロゴをそのまま使うなら上流の作者の許諾を得る。

### やると望ましい

1. 新しいファイルに `SPDX-License-Identifier` を書き、別ライセンスのファイルの一覧（1 節の表）を README か NOTICE にまとめる。
2. 非公式のフォークであり上流とは関係がない旨を、README と About に書く。
3. 上流へ戻す予定の変更は、ヘッダーの無い AGPL のファイルか、自分が著作権を持つファイルに閉じておく。
4. 4 節の表で「望ましい」の行（参照されていない告知文、localStorage のキー）を整理する。
5. 上流の作者に、フォークの存在、名前、ロゴの扱いを連絡する。
