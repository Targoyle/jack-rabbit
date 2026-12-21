# Rust と WebAssembly の依存クレートのライセンス

調査日は 2026-12-21 である。
クレートのバージョンは調査日に crates.io から引いた最新のものであり、今後変わりうる。
手元の環境は rustc 1.96.0（stable、`x86_64-pc-windows-msvc`）である。
本書は法的助言ではない。
手元で実行したり読んだりして得た事実を「確認」、筆者の判断を「解釈」として分けて書く。

## 調査の方法

`cargo info <crate>` で、各クレートの最新バージョンと `license` フィールドを引いた。
依存の集合は、リポジトリ外の一時フォルダに作ったクレート（候補一式を入れたものと `wgpu = "31"` だけを入れたもの）で、`cargo tree --target wasm32-unknown-unknown` を使って取った。
ビルドはしておらず、ビルドスクリプトも実行していない（一時フォルダは調査後に削除した）。
ライセンス本文の有無は、`cargo tree` が `~/.cargo/registry` に展開したソースを読んで確認した。
Rust 標準ライブラリについては、ツールチェーン同梱の `share/doc/rust/COPYRIGHT-library.html` と `lib/rustlib/wasm32-unknown-unknown/lib` を読んだ。
GPL との両立性は、FSF のライセンス一覧（https://www.gnu.org/licenses/license-list.html）に拠った。

## 1. 候補クレートのライセンス

「組込み」の列は、AGPL-3.0-or-later の成果物に静的リンクして配布してよいかを示す（解釈）。
FSF の一覧で GPLv3 と両立するとされるライセンスを ○ とし、それは AGPLv3 とも両立するという前提に立った。
「許可リスト」の列は、上流の `checkLicense.mjs` に通るかを示す。
上流は SPDX 式を評価せず文字列の完全一致で照合するので、○ は完全一致で通るもの、「式」は式として評価すれば許可済みの選択肢を選べるもの、× は許可リストに無いライセンスを含むものである。

| クレートとバージョン                                                                                                                                                                          | SPDX 式（crates.io の記載）           | 組込み   | 許可リスト |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | -------- | ---------- |
| wasm-bindgen 0.2.130、js-sys 0.3.107、web-sys 0.3.107、wasm-bindgen-futures 0.4.80、rayon 1.12.0、sha2 0.11.3、regex 1.13.2、hex 0.4.3、serde 1.0.230、serde_json 1.0.157、wgpu 31.0.1（注3） | `MIT OR Apache-2.0`                   | ○        | 式         |
| k256 0.14.0、simd-json 0.19.0（注3）                                                                                                                                                          | `Apache-2.0 OR MIT`                   | ○        | 式         |
| serde-wasm-bindgen 0.6.5、bech32 0.12.0、faster-hex 2.1.0、talc 5.2.0、lol_alloc 0.4.1（注4）                                                                                                 | `MIT`                                 | ○        | ○          |
| wasm-bindgen-rayon 1.3.0                                                                                                                                                                      | `Apache-2.0`                          | ○        | ○          |
| memchr 2.8.4、aho-corasick 1.1.5                                                                                                                                                              | `Unlicense OR MIT`                    | ○        | 式         |
| bytemuck 1.25.2                                                                                                                                                                               | `Zlib OR Apache-2.0 OR MIT`           | ○        | 式         |
| console_error_panic_hook 0.1.7                                                                                                                                                                | `Apache-2.0/MIT`（注1）               | ○        | 式         |
| dlmalloc 0.2.14                                                                                                                                                                               | `MIT/Apache-2.0`（注1）               | ○        | 式         |
| secp256k1 0.33.1                                                                                                                                                                              | `CC0-1.0`                             | ○（注2） | ×          |
| secp256k1-sys 0.14.1                                                                                                                                                                          | `CC0-1.0`（実態は `CC0-1.0 AND MIT`） | ○（注2） | ×          |

表の注と、あわせて確認した事実は次のとおりである。

- 注1：`/` 区切りは SPDX 式として不正な旧来の書き方で、推移依存の ff、group、halfbrown、value-trait、rustc-hash 1.1.0 も同じ書き方をしている。
- 注2：次の小節で扱う。
- 注3：simd-json（halfbrown → hashbrown 0.16.1 経由）と wgpu（hashbrown 0.17.2 経由）は、どちらも hashbrown の既定のハッシャとして foldhash 0.2.0（`Zlib` のみ）を持ち込む。
- simd-json はさらに、value-trait 経由で ryu 1.0.23（`Apache-2.0 OR BSL-1.0`）を持ち込む。
- 注4：lol_alloc 0.4.1 のパッケージにはライセンス本文のファイルが無く、リンク側では profiling 1.0.18（wgpu 経由）と wasm_sync 0.1.2（rayon 経由）も同じである。
- regex に伴う regex-syntax と regex-automata、serde に伴う serde_core と serde_derive は、どれも `MIT OR Apache-2.0` である。
- k256 は推移依存に subtle 2.6.1（`BSD-3-Clause`）を持ち込む。
- wasm-bindgen-rayon は `src/workerHelpers.js`（Apache-2.0、Google Inc. の著作権表示つき）を持ち、wasm-bindgen の snippets 機構で JavaScript として成果物に入る見込みである（解釈）。

### secp256k1 と同梱の libsecp256k1

確認した事実は次のとおりである。

- secp256k1-sys 0.14.1 の `license` は `CC0-1.0` で、ルートの `LICENSE` は CC0 1.0 Universal の本文である。
- 同梱の `depend/secp256k1/COPYING` は MIT ライセンス（Copyright (c) 2013 Pieter Wuille）であり、`src` と `include` には MIT を示す行が 92 箇所ある。
- `build.rs` は `cc` で `secp256k1.c` や `precomputed_ecmult.c` などをコンパイルし、wasm32 では `wasm/wasm.c` も加えるので、wasm32 向けの C コンパイラがビルド時に要る。
- `src/wycheproof/WYCHEPROOF_COPYING` は Apache-2.0 だが、テストベクタ用であり `build.rs` のコンパイル対象ではない。

解釈は次のとおりである。

- secp256k1-sys の実際の条件は `CC0-1.0 AND MIT` とみなすべきであり、メタデータの `CC0-1.0` だけを信じると About に MIT の著作権表示を出し忘れる。
- FSF の一覧は CC0 を GPL と両立するとしつつ、特許の許諾を明示的に含まないことと、ソフトウェアには勧めないことを注記している。
- そのため CC0-1.0 を全体の許可リストに入れるかは判断が分かれ、4 節ではクレート単位の例外にとどめる案を示す。
- k256 は純 Rust の `Apache-2.0 OR MIT` で、C コンパイラも例外設定も要らないので、ライセンス管理の手間だけを見れば k256 のほうが軽い（性能の比較は本書の対象外である）。

### wgpu の依存

確認した事実は次のとおりである。

- 既定機能のまま wasm32 向けに解決すると、リンク側（proc-macro の下を除く normal 依存）は wgpu 本体を含めて 37 クレートで、wgpu-core、wgpu-hal、naga は入らなかった。
- 37 クレートの大半は `MIT OR Apache-2.0` 系か `MIT` で、それ以外は foldhash（`Zlib`）、rustc-hash 1.1.0（`Apache-2.0/MIT`）、raw-window-handle と macro_rules_attribute（`Zlib` を含む OR 式）、bytemuck、unicode-ident である。
- `--target all` では libloading（`ISC`）、slotmap（`Zlib`）、objc2 系、glow、zerocopy（いずれも `Zlib` か `BSD-2-Clause` を含む OR 式）が加わるが、どれもネイティブ向けである。
- `webgl` 機能を足すと、調査日時点では `wgpu-core-deps-wasm = "^31.0.0"` を満たすバージョンが crates.io に無く依存解決が失敗したので、WebGL へのフォールバックで増える依存は未確認である。

WebGPU 専用で使う限り、wgpu が新たに求めるライセンスは `Zlib` と `Unicode-3.0` だけである（解釈）。

## 2. リンクされるものとビルドにだけ使うもの

確認した事実は次のとおりである。

- 候補一式（wgpu を除く）を wasm32 向けに解決すると、`cargo tree -e normal,no-proc-macro` で得たリンク側の集合は 88 クレートだった。
- ビルドにだけ使うクレートは次のとおりで、式はどれも `MIT OR Apache-2.0` 系、`MIT`、`Zlib OR Apache-2.0 OR MIT` のいずれかだった。
  - **proc-macro 本体**：serde_derive、wasm-bindgen-macro、bytemuck_derive、rustversion（wgpu ではさらに document-features、pastey、macro_rules_attribute-proc_macro）
  - **proc-macro の依存**：syn 3.0.10、quote 1.0.47、proc-macro2 1.0.107、wasm-bindgen-macro-support、bumpalo（wgpu ではさらに litrs）
  - **build-dependencies**：cc 1.15.0、find-msvc-tools、shlex（いずれも secp256k1-sys から）、autocfg、cfg_aliases（wgpu から）
- unicode-ident 1.0.27（`(MIT OR Apache-2.0) AND Unicode-3.0`）は proc-macro2 の依存であると同時に wasm-bindgen-shared 0.2.130 の normal 依存でもあるので、wasm-bindgen を使う限りリンク側の集合に必ず入る。
- そのコードが最終的な .wasm に残るかは、ビルドしていないので未確認である。
- `RUSTFLAGS` に `-C target-feature=+simd128,+relaxed-simd` や `+atomics,+bulk-memory,+mutable-globals` を与えても、リンク側の集合は候補一式でも wgpu でも変わらなかった。

上流の許可リストの文字列に無い式が出る箇所を、集合ごとにまとめる。

| 式                                    | クレート                   | 集合                             | 対応                                 |
| ------------------------------------- | -------------------------- | -------------------------------- | ------------------------------------ |
| `(MIT OR Apache-2.0) AND Unicode-3.0` | unicode-ident              | リンク側とビルド側               | `Unicode-3.0` の追加が必須           |
| `Zlib`                                | foldhash                   | リンク側（simd-json、wgpu 経由） | `Zlib` の追加が必須                  |
| `CC0-1.0`                             | secp256k1、secp256k1-sys   | リンク側                         | 採用するならクレート単位の例外       |
| `Unlicense OR MIT`                    | memchr、aho-corasick       | リンク側                         | 式を評価すれば追加は不要             |
| `Apache-2.0 OR BSL-1.0`               | ryu                        | リンク側                         | 同上                                 |
| `Zlib OR Apache-2.0 OR MIT`           | bytemuck、bytemuck_derive  | 両方                             | 同上                                 |
| `MIT/Apache-2.0` など                 | dlmalloc ほか（1 節の注1） | リンク側                         | `/` を `OR` に読み替える正規化が必要 |

方針は次のとおりである（解釈）。

- 表示の義務はリンク側の集合だけに生じる。
  MIT や Apache-2.0 の条件はソフトウェアやその実質的な部分のコピーを配布するときにかかり、proc-macro やビルド依存は成果物にコピーされないからである。
- proc-macro が生成したコード（serde_derive の展開結果など）に元のライセンスが及ぶかは判断が分かれうるが、該当するクレートはどれも寛容なライセンスなので実害は小さい。
- 検査は、配布物に入らないビルドツールに GPL などが紛れ込んだときにも気付けるよう、ビルド側も含めて行う。
- 表示は過大でも義務を外すことはないので、wasm-bindgen-shared 経由の unicode-ident のように、リンカで除去されるかもしれない例も表示に含める。

## 3. Rust 標準ライブラリ

確認した事実は次のとおりである。

- rustc コンポーネントに含まれる `COPYRIGHT-library.html` は、標準ライブラリを `Apache-2.0 OR MIT` としている。
- 同ファイルが挙げるツリー内の主な例外は、`library/core/src/unicode/unicode_data.rs`（`Unicode-3.0`）、`library/std/src/sync/mpmc`（Crossbeam 由来、`Apache-2.0 OR MIT`）、Fuchsia 用のミューテックス（`BSD-2-Clause AND (Apache-2.0 OR MIT)`）である。
- 同ファイルのツリー外依存 35 件のうち `MIT OR Apache-2.0` 系以外は、foldhash 0.2.0（`Zlib`）、fortanix-sgx-abi（`MPL-2.0`）、r-efi と r-efi-alloc（`LGPL-2.1-or-later` を含む OR 式）、wasi と wit-bindgen（`Apache-2.0 WITH LLVM-exception` を含む OR 式）、vex-sdk（`MIT`）である。
- wasm32-unknown-unknown の sysroot には core、alloc、std、compiler_builtins、dlmalloc、hashbrown、memchr、gimli、addr2line、object、miniz_oxide、adler2、std_detect などの rlib があり、このうち compiler_builtins、addr2line、object、miniz_oxide、adler2、memchr は `COPYRIGHT-library.html` に個別の記載が無い。
- crates.io 上の compiler_builtins 0.1.160 は `MIT AND Apache-2.0 WITH LLVM-exception AND (MIT OR Apache-2.0)`、libm 0.2.16 は `MIT` だが、標準ライブラリが使うものと同じバージョンかは未確認である。
- rust-src コンポーネントは入っておらず、`library/` のソースは読んでいない。

解釈は次のとおりである。

- About に「Rust standard library（rustc 1.96.0）」の固定エントリを 1 件足し、SPDX を `(MIT OR Apache-2.0) AND Unicode-3.0` として MIT と Unicode-3.0 の本文を入れる。
- core の Unicode テーブルは `char` のメソッドや書式化から使われるので、リンクされる前提で扱う。
- compiler_builtins のうち compiler-rt 由来の部分は LLVM-exception でオブジェクト形式での表示条件が外れるが、MIT の部分（libm 由来など）は残るので、MIT の本文はやはり必要である。
- foldhash が wasm32 の std で実際に使われるかは未確認なので、安全側に倒して `Zlib` の本文もエントリに入れる。
- これらは利用側の `cargo metadata` に現れず、cargo-deny でも cargo-about でも拾えないので、手書きの固定エントリとして管理し、ツールチェーンを上げるたびに `COPYRIGHT-library.html` と照合する。

### -Z build-std を使う場合

確認できたのは、wasm-bindgen-rayon 1.3.0 の README が nightly、`-Z build-std=panic_abort,std`、`+atomics,+bulk-memory` を求め、`nightly-2024-08-02` で試験したと書いていることだけである。
nightly は手元に無いので、以下はすべて未確認の解釈である。

- ソースは同じ `library/` なので、ライセンスの条件は変わらない。
- 参照すべき `COPYRIGHT-library.html` は `rust-toolchain.toml` で固定した nightly のものになり、スレッド対応のビルドだけを nightly で行うなら、About の std エントリに両方の rustc のバージョンを書く。
- 標準ライブラリの依存（dlmalloc、hashbrown など）は rust-src 同梱の lockfile に従って取得とビルドが行われるが、利用側の `cargo metadata` には出ない見込みで、固定エントリで補う点は変わらない。

## 4. 検査の仕組み

cargo-deny と cargo-about の挙動は、crates.io から取得したソース（cargo-deny 0.22.3、cargo-about 0.9.3）を読んで確認した。

| 方式                                                | (a) 許可リストとの照合                                                                                                                    | (b) 本文付きの一覧                                                                                   | プロジェクト内での導入                          |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| cargo-deny 0.22.3                                   | SPDX 式を評価する。クレート単位の例外と clarify（xxHash32 で照合）がある。`[graph] targets` にターゲット機能も書ける。                    | 本文は出せない。`cargo deny list` が出すのは名前とライセンスの対応（human、json、tsv）だけである。   | `cargo install --root` で可能。MSRV は 1.95.0。 |
| cargo-about 0.9.3                                   | `accepted` で満たせない式があると `generate` がエラーで終了し、出力しない。クレート単位の `accepted` と clarify（SHA-256 で照合）がある。 | `--format json` でクレートと本文を出す。本文のファイルが無いクレートには SPDX の正準テキストを補う。 | `cargo install --root` で可能。MSRV は 1.88.0。 |
| `cargo tree` か `cargo metadata` と node スクリプト | SPDX 式の評価を自作する。`/` 区切りの正規化も要る。                                                                                       | 上流の `generatePackageInfo.mjs` と同じく、ファイル名から本文を探す処理を自作する。                  | 追加の導入は不要。                              |

比較の決め手になった確認事項は次のとおりである。

- cargo-deny は `[licenses]` の `include-build`（既定は true）で、cargo-about は `ignore-build-dependencies` で build-dependencies を外せるが、どちらも proc-macro を normal 依存として扱うので、その下の syn なども検査に残る。
- cargo-about の `targets` は triple だけを受け取り、ターゲット機能は渡せない。
- cargo-about がネットワークからファイルを取得するのは、clarify や workarounds で git の取得元を指定したときだけである。
- cargo-about は clarify のチェックサムが合わないと警告を出して clarify を無視するだけで、`--fail` を付けても止まらない。
- 生の `cargo metadata --filter-platform wasm32-unknown-unknown` の resolve を normal の辺だけたどると 100 クレートになり、`cargo tree` の 88 より 12 多かった。
  rand（secp256k1 の optional 依存）や defmt（faster-hex の optional 依存で、dev 依存と同名）など、有効になっていない依存が混ざるためで、cargo-deny と cargo-about が内部でこれを除くかは未確認である。
- npm に `cargo-deny` や `cargo-about` という名前のパッケージは無く（`npm view` が 404）、npm の devDependency として入れる道は無い。
- node 方式で使える spdx-expression-parse 3.0.1 と spdx-satisfies 4.0.1 は、license-checker の推移依存として `package-lock.json` にすでにある。

### 推す方式

cargo-about を 1 つだけプロジェクト内に入れ、(a) と (b) を同じ実行で兼ねる方式を推す。

- 照合に失敗すると出力しないので、(b) の生成がそのまま (a) の関門になり、上流が 2 つのスクリプトで行うことを 1 回の実行で済ませられる。
- 本文の無いクレートの補完、`/` 区切りの補正、clarify の検証が組み込まれており、node 方式でこれらを自作するより保守が軽い。
- ただし正準テキストで補った本文には固有の著作権表示が入らないので、lol_alloc、profiling、wasm_sync は、clarify で git の LICENSE を指すか手で補うかを別途決める。
- cargo-deny とは開発元（Embark Studios）と SPDX の処理系が共通なので、脆弱性勧告や重複の検出が欲しくなれば、ライセンスの照合は cargo-about に一本化したまま cargo-deny を足せる。
- ターゲット機能で依存が変わる可能性には、CI で `RUSTFLAGS` を変えた `cargo tree` の出力を比較して備える（調査時点では差は無かった）。

導入と実行の例は次のとおりである（パスは仮のもの）。

```sh
# プロジェクト内に固定バージョンで入れる（.tools/ は .gitignore に入れる）
cargo install cargo-about --version 0.9.3 --locked --root .tools/cargo
# 照合と JSON 出力。受け入れられない式や本文を判定できないクレートがあれば非 0 で終了する
PATH="$PWD/.tools/cargo/bin:$PATH" cargo about generate \
  --manifest-path crates/Cargo.toml --workspace --locked --fail \
  --format json -o build/rust-licenses.json
```

`--offline` を付けると clarify が使われない場合があると cargo-about の文書にあるので、`--locked` にとどめる。
`about.toml` の雛形は次のとおりである。

```toml
# 上流の許可リストから npm 固有のものを除き、Zlib と Unicode-3.0 を足した。先頭ほど優先される。
accepted = ["MIT", "Apache-2.0", "ISC", "BSD-3-Clause", "0BSD", "Unlicense", "Zlib", "Unicode-3.0"]
targets = ["wasm32-unknown-unknown"]
ignore-build-dependencies = false # ビルド側も検査する。表示が過大になるのは許容する。
ignore-dev-dependencies = true
private = { ignore = true }

# 以下は secp256k1 を採用する場合だけ残す。CC0-1.0 はクレート単位で許す。
[secp256k1]
accepted = ["CC0-1.0"]

[secp256k1-sys]
accepted = ["CC0-1.0"]

[secp256k1-sys.clarify]
license = "CC0-1.0 AND MIT"

[[secp256k1-sys.clarify.files]]
path = "LICENSE"
license = "CC0-1.0"
checksum = "7179683e8000e6bdc9bbc60d85edf0a4ac8e76f951857f54fcb775d5886f1309"

[[secp256k1-sys.clarify.files]]
path = "depend/secp256k1/COPYING"
license = "MIT"
checksum = "a735999c7e5649df6fcda6fb06ab97435851c392b1b93494ae8725f37441632f"
```

チェックサムは、secp256k1-sys 0.14.1 の該当ファイルの SHA-256 を手元で計算した値である。
clarify の不一致は `--fail` で止まらないので、合流スクリプトの側で secp256k1-sys の SPDX に `MIT` が含まれることを検査する。
合流スクリプトは cargo-about の JSON を `public/packageInfo.json` の `packages` と同じ形に変換する（About の型に無い `source` は画面側で無視される）。

```js
// 合流スクリプトの骨子（例）
import fs from 'node:fs/promises';

const about = JSON.parse(await fs.readFile('build/rust-licenses.json', 'utf8'));
const entries = new Map(
  about.crates.map(({ package: p, license }) => [
    p.id,
    { name: p.name, version: p.version, licenseSpdx: license, source: 'cargo', texts: [] },
  ]),
);
for (const lic of about.licenses) {
  for (const { crate: p } of lic.used_by) entries.get(p.id)?.texts.push(lic.text);
}
const secp = [...entries.values()].find((e) => e.name === 'secp256k1-sys');
if (secp && !secp.licenseSpdx.includes('MIT')) throw new Error('secp256k1-sys の clarify が無効');
export const rustPackages = [...entries.values()].map(({ texts, ...e }) => ({
  ...e,
  licenseText: texts.join('\n\n'),
}));
```

上流の `npm run dev` は毎回 `generatePackageInfo` を呼ぶので、開発時は JSON が無ければ Rust 側を省き、`npm run build` では JSON が無ければ失敗させる。
標準ライブラリの固定エントリ（3 節）も、この合流の段で足す。

## 5. 開発時だけ使う Python ツール

uv で入れる ruff や pytest は配布物に入らないので、About への表示も許可リストとの照合も要らない（解釈）。
依存は `pyproject.toml` の `[dependency-groups]` に置いて実行時依存と分け、`.venv` が Vite の `public/` 配下に入らない配置にする。
Python のスクリプトが生成したデータやコード（Unicode の表など）を成果物に入れる場合は、ツールではなく入力データのライセンスが表示の対象になる。
