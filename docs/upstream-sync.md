# 上流の取り込み

## リモートとブランチ

| 名前       | 指すもの                                                                  |
| ---------- | ------------------------------------------------------------------------- |
| `upstream` | https://github.com/syusui-s/rabbit 。取得にだけ使い、push しない          |
| `origin`   | まだ無い。公開先を決めたら足す                                            |
| `main`     | jack-rabbit の本線。上流の `main` の `e51b86c`（2026-12-21 時点）から分岐 |

## 取り込みの手順

```powershell
git fetch upstream
git merge upstream/main
npm ci
node scripts/buildWasm.mjs
npm test
npm run tsc
npm run lint
```

rebase ではなく merge を使う。
上流のどの commit を取り込んだかが履歴に残り、公開したあとに履歴を書き換えずに済む。

`package-lock.json` が衝突したら、手で解決せず、上流の内容を採ってから `npm install` で再生成する。

## フォークが変更した上流のファイル

上流のファイルを変えたら、この表に足す。
取り込みで衝突したときに、どちらの変更を残すかをここで判断する。

| ファイル                         | 変更                                                            | 理由                                                                        |
| -------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `.gitignore`                     | 末尾に、フォークの生成物の行を追加                              | `.build/`、`.tools/`、`.venv/`、`public/wasm/` など                         |
| `eslint.config.mjs`              | `ignores` に `public/wasm/` を追加                              | wasm-bindgen が生成した JS を lint の対象から外す                           |
| `.github/workflows/ci.yml`       | 「Set CNAME」と「Deploy」を、上流のリポジトリでだけ動くよう限定 | フォークから上流のドメイン名でデプロイしないようにする                      |
| `README.md`                      | 冒頭に、フォークである旨の表示を追加                            | AGPL 第 5 条 a（改変した旨と日付の表示）                                    |
| `src/nostr/usePool.ts`           | プールの親クラスを `ManagedPool` に変え、WebSocket の実装を渡す | WebSocket が残り続ける問題と、購読が戻らない問題の修正（`src/nostr/pool/`） |
| `src/pages/Hello.tsx`            | タイトルを「JackRabbit」に変え、アイコンの参照先を変更          | フォークの名前とアイコン                                                    |
| `src/components/modal/About.tsx` | アイコンの参照先を変更                                          | 同上                                                                        |
| `src/core/colorThemes.ts`        | テーマごとのアイコンの参照先を変更                              | 同上                                                                        |
| `index.html`                     | favicon の参照先を変更                                          | 同上                                                                        |
| `public/manifest.json`           | アイコンの参照先を変更                                          | 同上                                                                        |

アイコン（`public/images/jack-rabbit*.png`）は、上流の `public/images/rabbit*.png` にサングラスを重ねて作っている。
上流の画像が変わったら、`uv run python tools/make_icons.py` で作り直す。

## 上流に無いファイルのうち、全体に影響するもの

`.gitattributes` は、すべてのテキストファイルの改行コードを LF に固定する。
上流には `.gitattributes` が無く、Windows の `core.autocrlf=true` で clone すると作業ツリーが CRLF になる。
Prettier は既定で LF を要求するので、CRLF のままでは `npm run lint` が全ファイルで失敗する。
リポジトリに記録されている内容は上流と同じ LF なので、この設定で上流との差分は生じない。

## 上流へ変更を戻すとき

上流の `CONTRIBUTING.md` は、PR を作った時点で、その貢献が AGPL-3.0-or-later で許諾されることに同意したとみなす、としている。
上流に戻せそうな修正は、フォーク独自の仕組み（wasm、Python）に依存しない形で、独立した commit にしておく。
