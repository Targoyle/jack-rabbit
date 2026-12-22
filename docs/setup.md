# 環境の作り方

前提は Windows と PowerShell。
生成物とツールはプロジェクトのフォルダの中に置き、グローバルには入れない。

## 必要なもの

| もの           | 動作を確認したバージョン | 備考                                                                          |
| -------------- | ------------------------ | ----------------------------------------------------------------------------- |
| Node.js と npm | 24.16.0、12.2.3          | 上流の CI は Node.js 25.9.0 を使う                                            |
| Rust           | stable 1.96.0            | `rust-toolchain.toml` が `wasm32-unknown-unknown`、rustfmt、clippy を指定する |
| uv             | 0.13.1                   | Python は 3.14（`.python-version`）                                           |
| Git            | 2.54.0                   |                                                                               |

`rust-toolchain.toml` は `channel = "stable"` なので、導入済みの stable をそのまま使う。
ターゲットやコンポーネントが足りないと、cargo を実行したときに rustup が自動で取得して `~/.rustup` に入れる。
初回は先に `rustup show` で、`wasm32-unknown-unknown` が導入済みかを確認する。

## 手順

```powershell
npm ci
cargo install wasm-bindgen-cli --version 0.2.130 --locked --root .tools
node scripts/buildWasm.mjs
uv sync
```

- `npm ci` は依存を `node_modules/` に入れる。あわせて husky が `.git/config` に `core.hooksPath=.husky/_` を設定する。
- wasm-bindgen の CLI は、ルートの `Cargo.toml` にある `wasm-bindgen` と同じバージョンにする。食い違うと wasm-bindgen がエラーで止まる。
- `node scripts/buildWasm.mjs` は `public/wasm/` に、コアの 3 つの階層の wasm、署名用の wasm、`manifest.json` を作る。
- `uv sync` は `.venv/` を作る。キャッシュは `pyproject.toml` の `cache-dir` の指定で `.uv-cache/` に入る。

npm 12 は、依存パッケージの install スクリプトを既定で実行しない。
2026-12-21 の `npm ci` では `secp256k1` と `unrs-resolver` の 2 件が止められたが、テスト、型検査、lint、wasm のビルドはそのまま通った。

## 動作の確認

```powershell
npm test
npm run tsc
npm run lint
cargo test --workspace
uv run pytest
uv run python tools/wasm_report.py
```

`npm test` のうち `src/wasm/core.test.ts` は、`public/wasm/manifest.json` が無ければ飛ばされる。
wasm をビルドしていない環境でも、上流のテストはそのまま通る。

## プロジェクトの外に書き込まれるもの

| 場所                       | 中身                               |
| -------------------------- | ---------------------------------- |
| `%LOCALAPPDATA%\npm-cache` | npm のダウンロードキャッシュ       |
| `~\.cargo\registry`        | クレートのソースと索引のキャッシュ |

どちらも複数のプロジェクトが共有するキャッシュで、消しても次の導入で再取得される。
uv のキャッシュは `pyproject.toml` でプロジェクト内に向けてあるので、`%LOCALAPPDATA%\uv\cache` には書き込まれない。
npm は環境変数 `npm_config_cache`、cargo は `CARGO_HOME` で置き場所を変えられるが、このプロジェクトでは設定していない。

## pre-commit フック

上流の `.husky/pre-commit` が、commit のたびに次の 4 つを実行する。

1. `npm test`
2. `npx lint-staged`（stage した js、mjs、ts、tsx、json に Prettier と ESLint をかける）
3. `npm run checkLicense`（npm の本番依存のライセンスを許可リストと照合する）
4. `npm run checkSecrets`（`nsec1` で始まる文字列を探す）

`checkSecrets` は、名前が `.` で始まるフォルダ、`node_modules`、`public`、`dist` 以外をすべて読む。
cargo の既定の `target/` を使うと commit のたびにビルド生成物まで読まれるので、`.cargo/config.toml` で `.build/` に向けてある。

## スレッド対応のビルドに必要なもの（未導入）

共有メモリのスレッド（`atomics`）を使う wasm は、標準ライブラリを同じ設定で再ビルドする必要がある。
wasm-bindgen-rayon 1.3.0 の README は、nightly と `-Z build-std=panic_abort,std` を求めている。
nightly と rust-src は、プロジェクトの外の `~/.rustup` に入る。

```powershell
rustup toolchain install nightly --component rust-src --target wasm32-unknown-unknown
```

導入後に `scripts/buildWasm.mjs` へ階層を足す。設計上の前提は `docs/wasm-tiers.md` にある。
