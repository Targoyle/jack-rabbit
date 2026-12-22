# 上流の取り込み

## リモートとブランチ

| 名前       | 指すもの                                                                  |
| ---------- | ------------------------------------------------------------------------- |
| `upstream` | https://github.com/syusui-s/rabbit 。取得にだけ使い、push しない          |
| `origin`   | https://github.com/Targoyle/jack-rabbit 。公開先                          |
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

| ファイル                                               | 変更                                                                                                                                                                                                                                           | 理由                                                                                                                                                                                                                |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.gitignore`                                           | 末尾に、フォークの生成物の行を追加                                                                                                                                                                                                             | `.build/`、`.tools/`、`.venv/`、`public/wasm/` など                                                                                                                                                                 |
| `eslint.config.mjs`                                    | `ignores` に `public/wasm/` と `.build/` を追加                                                                                                                                                                                                | 生成された JS を lint の対象から外す                                                                                                                                                                                |
| `.github/workflows/ci.yml`                             | 「Set CNAME」と「Deploy」を、上流のリポジトリでだけ動くよう限定                                                                                                                                                                                | フォークから上流のドメイン名でデプロイしないようにする                                                                                                                                                              |
| `README.md`                                            | 冒頭にフォークである旨の表示を追加。名前と、使い方の URL を変更                                                                                                                                                                                | AGPL 第 5 条 a（改変した旨と日付の表示）と、フォークの名前                                                                                                                                                          |
| `package.json`、`package-lock.json`                    | `name` を `jack-rabbit` に変更                                                                                                                                                                                                                 | フォークの名前                                                                                                                                                                                                      |
| `CONTRIBUTING.md`、`.github/ISSUE_TEMPLATE/`           | 報告先のリンクをフォークに変え、担当者の指定を削除                                                                                                                                                                                             | 上流の作者に報告が届かないようにする                                                                                                                                                                                |
| `src/nostr/usePool.ts`                                 | プールの親クラスを `ManagedPool` に変え、WebSocket の実装と署名検証の仕組みを渡す。接続の帳簿（`relaySocketRegistry`）を export。ページの状態の監視（`pageLifecycle`）をプールに渡し、接続の点検の結果をバグ報告の記録（`lifecycleLog`）へ送る | WebSocket が残り続ける問題と購読が戻らない問題の修正、署名検証の Worker 化（`src/nostr/pool/`）。帳簿はバグ報告の診断情報が読む。凍結やスリープから戻ったときに接続を点検するため（`docs/websocket-exhaustion.md`） |
| `src/pages/Hello.tsx`                                  | 名前、アイコン、説明文、著作権の表示、ソースのリンクを変更。秘密鍵の入力欄（`src/fork/signer/SecretKeyLogin.tsx`）を追加。拡張機能が無いときの文言を変え、拡張機能でログインしたことを記録する                                                 | フォークの名前と、AGPL の表示の義務。秘密鍵でのログイン（`docs/local-signer.md`）                                                                                                                                   |
| `src/components/modal/About.tsx`                       | 同上。上流へのバグ報告のボタンを、アプリ内のバグ報告のダイアログ（`src/fork/feedback/`）を開くボタンに置き換え、commit の定義を `src/fork/forkInfo.ts` に移動。使用ライブラリの一覧と、ライブラリごとの許諾文を折りたたみに変更                | 同上。一覧が長く、画面の残りを読みにくくするため                                                                                                                                                                    |
| `src/components/SideBar.tsx`                           | アイコンの代替テキストの名前を変更。モバイル用投稿ボタンを画面中央へ寄せ直し                                                                                                                                                                   | フォークの名前。ボタンの中心が画面中央より右へずれていたため                                                                                                                                                        |
| `src/core/colorThemes.ts`                              | テーマごとのアイコンの参照先を変更                                                                                                                                                                                                             | 同上                                                                                                                                                                                                                |
| `index.html`                                           | 名前、favicon、リンク共有の情報（OGP）を変更。iPhoneのホーム画面追加用アイコンと表示設定を追加。X の `widgets.js` の読み込みを削除                                                                                                             | フォークの名前と公開先。起動するたびに X へ接続しないようにする                                                                                                                                                     |
| `src/components/event/textNote/PreviewedLink.tsx`      | X の埋め込みを `src/fork/twitterWidgets.ts` 経由で描画                                                                                                                                                                                         | `widgets.js` を、ツイートを表示するときだけ読み込む                                                                                                                                                                 |
| `public/manifest.json`、`public/404.html`              | 名前とアイコンを変更。表示形式をstandaloneにし、192/512アイコンを追加                                                                                                                                                                          | フォークの名前                                                                                                                                                                                                      |
| `src/nostr/parseTextNote.ts`                           | 冒頭で wasm の走査結果があればそれを返す。`decode` を `src/nostr/decodeNip19.ts` に置き換え                                                                                                                                                    | 投稿本文の解析の高速化（`src/wasm/textNoteScanner.ts`）。wasm が無い環境では従来どおり。`decode` は下の行と同じ理由                                                                                                 |
| `src/pages/Permalink.tsx`                              | `decode` を `src/nostr/decodeNip19.ts` に置き換え                                                                                                                                                                                              | nostr-tools 2.10.1 の `decode` は、壊れた TLV を渡すと無限ループしてタブが固まる                                                                                                                                    |
| `src/core/contentFilter.ts`                            | 正規表現をキャッシュして使い回す                                                                                                                                                                                                               | 適用のたびに `new RegExp` を作っていたため                                                                                                                                                                          |
| `scripts/generatePackageInfo.mjs`                      | wasm にリンクされる Rust クレートと標準ライブラリの表示を足す。パッケージのファイルから拾えない許諾文を補う処理（`scripts/bundledNotices.mjs`）を呼ぶ                                                                                          | About の依存一覧に、npm の依存だけでなく Rust 側の表示も出すため（`scripts/rustLicenses.mjs`）。nostr-wasm、webln と、nostr-wasm に内包された libsecp256k1 の表示が一覧に無かったため                               |
| `src/index.tsx`                                        | `@/fork/feedback/errorLog` と `@/fork/feedback/lifecycleLog` の import を 1 行ずつ追加                                                                                                                                                         | バグ報告に添える直近のエラーと、ページの凍結や復帰の記録を、起動時から始める                                                                                                                                        |
| `src/locales/ja.ts`、`src/locales/en.ts`               | `fork` キーを 1 つ足し、`src/fork/locales/` の文言をそこに入れる                                                                                                                                                                               | フォークが足す画面の文言を、上流のファイルの外に置く                                                                                                                                                                |
| `src/App.tsx`                                          | 秘密鍵の再入力を待っている間は、ホームの代わりにログイン画面を出す                                                                                                                                                                             | 秘密鍵を保存しないので、開き直したタブには鍵が無い（`docs/local-signer.md`）                                                                                                                                        |
| `src/components/modal/Config.tsx`                      | 「プロフィール」に、ログイン方法とログアウトの項目（`src/fork/signer/SignerSection.tsx`）を追加                                                                                                                                                | 秘密鍵でのログインには、鍵を消すログアウトが要る                                                                                                                                                                    |
| `src/hooks/usePersistStatus.ts`                        | ログイン済みのフラグを下ろす `loggedOut` を追加                                                                                                                                                                                                | ログアウトしたあとに、ログイン画面へ戻すため                                                                                                                                                                        |
| `src/nostr/useCommands.ts`、`src/utils/imageUpload.ts` | 署名と NIP-04 を、`window.nostr` の直接の呼び出しから `activeSigner()`（`src/nostr/signer/`）経由に変更                                                                                                                                        | 拡張機能と、秘密鍵を持つ Worker を、同じ呼び出しで使うため                                                                                                                                                          |
| `src/nostr/usePubkey.ts`                               | 秘密鍵でログインしているときは、署名用の Worker が返した公開鍵を使う                                                                                                                                                                           | 秘密鍵でのログインでは、`window.nostr` から公開鍵を取れない                                                                                                                                                         |

上流が `nostr-tools/nip19` の `decode` を新しい場所で使い始めたら、取り込むときに `src/nostr/decodeNip19.ts` に置き換える。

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
