/** Texts of the login methods and the signer. Used as `fork.signer.*`. */
export const signerJa = {
  extensionNotFound: 'ブラウザ拡張機能が見つかりません',
  extensionNotFoundMessage: '拡張機能をインストールすると、拡張機能でログインできます。',
  secretKeyLogin: '秘密鍵でログイン',
  secretKey: '秘密鍵（nsec または 16 進数）',
  enterAgain: '秘密鍵は保存していないため、もう一度入力してください。',
  notSaved:
    '秘密鍵は保存しません。ページを開き直すたびに入力が必要なので、パスワードマネージャーに登録して入力してください。',
  extensionIsSafer:
    '拡張機能のほうが安全です。拡張機能なら、このページに秘密鍵を渡さずにログインできます。',
  login: 'ログイン',
  loggingIn: 'ログインしています...',
  invalidSecretKey: '秘密鍵の形式が正しくありません。もう一度入力してください。',
  loginTimeout: '時間内に応答がありませんでした。もう一度入力してください。',
  loginFailed: 'ログインできませんでした。もう一度入力してください。',
  loginMethod: 'ログイン方法',
  methodExtension: 'ブラウザ拡張機能（NIP-07）',
  methodSecretKey: '秘密鍵（このタブの Worker が保持）',
  heldByWasm: '秘密鍵は WebAssembly のメモリの中にあります。',
  heldByJavaScript: 'WebAssembly を使えないため、秘密鍵は JavaScript のメモリの中にあります。',
  logout: 'ログアウト',
  logoutExtension: 'ログイン画面に戻ります。',
  logoutSecretKey:
    'このタブが保持している秘密鍵を消して、ログイン画面に戻ります。ほかのタブのログインは残ります。',
};

export const signerEn = {
  extensionNotFound: 'No browser extension was found',
  extensionNotFoundMessage: 'Install an extension to log in with it.',
  secretKeyLogin: 'Log in with a secret key',
  secretKey: 'Secret key (nsec or hex)',
  enterAgain: 'Your secret key was not saved. Please enter it again.',
  notSaved:
    'Your secret key is not saved. You need to enter it every time you open the page, so keep it in a password manager and let it fill this field.',
  extensionIsSafer:
    'A browser extension is the safer choice: you can log in without giving your secret key to this page.',
  login: 'Log in',
  loggingIn: 'Logging in...',
  invalidSecretKey: 'This is not a valid secret key. Please enter it again.',
  loginTimeout: 'The login took too long. Please enter your key again.',
  loginFailed: 'The login failed. Please enter your key again.',
  loginMethod: 'Login method',
  methodExtension: 'Browser extension (NIP-07)',
  methodSecretKey: 'Secret key (held by a worker of this tab)',
  heldByWasm: 'The secret key is in WebAssembly memory.',
  heldByJavaScript: 'WebAssembly is not available, so the secret key is in JavaScript memory.',
  logout: 'Log out',
  logoutExtension: 'You will return to the login screen.',
  logoutSecretKey:
    'The secret key held by this tab is wiped and you return to the login screen. Logins in other tabs remain.',
} satisfies typeof signerJa;
