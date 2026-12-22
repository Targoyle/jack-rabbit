/** Texts of the bug report dialog. Used as `fork.feedback.*`. */
export const feedbackJa = {
  title: 'バグ報告',
  description:
    '入力したコメントと下の診断情報を、このサイトのサーバーに送ります。送った内容はサーバーに保存されます。診断情報には、ブラウザと画面の情報、リレーの URL と接続の状態、直近のエラーなどが入ります。公開鍵、投稿や DM の内容、検索語は集めません。送る前に内容を確認してください。',
  comment: '何が起きたか（任意）',
  diagnostics: '送信する診断情報',
  collecting: '診断情報を集めています…',
  send: '送信する',
  copy: 'クリップボードにコピー',
  copied: 'コピーしました',
  copyManually: '手でコピーしてください',
  cancel: 'やめる',
  close: '閉じる',
  checking: '送信できるかを確認しています…',
  unavailable:
    '今は送信できません。「クリップボードにコピー」で内容をコピーして、ほかの方法で報告してください。',
  sending: '送信しています…',
  sent: '送りました。',
  receipt: '受付番号: ',
  receiptNote: 'あとで問い合わせるときにこの番号を添えると、報告を探しやすくなります。',
  rateLimited:
    '短い時間に報告が続いたため、受け付けられませんでした。1 分ほど待ってから、もう一度送ってください。',
  rejected: '送れませんでした（HTTP {{status}}）',
  unreachable: '送れませんでした（通信できませんでした）',
  copyHint: '「クリップボードにコピー」で内容をコピーして、ほかの方法で報告することもできます。',
};

export const feedbackEn = {
  title: 'Bug report',
  description:
    "Your comment and the diagnostic information below are sent to this site's server and stored there. The diagnostic information includes details of your browser and screen, relay URLs and connection states, and recent errors. Public keys, the content of posts and DMs, and search terms are not collected. Please check the content before sending.",
  comment: 'What happened (optional)',
  diagnostics: 'Diagnostic information to be sent',
  collecting: 'Collecting diagnostic information…',
  send: 'Send',
  copy: 'Copy to clipboard',
  copied: 'Copied',
  copyManually: 'Please copy it by hand',
  cancel: 'Cancel',
  close: 'Close',
  checking: 'Checking whether the report can be sent…',
  unavailable:
    'The report cannot be sent now. Use "Copy to clipboard" and report it in another way.',
  sending: 'Sending…',
  sent: 'Sent.',
  receipt: 'Receipt number: ',
  receiptNote: 'Quoting this number later helps to find your report.',
  rateLimited:
    'Refused because reports came in quick succession. Please wait about a minute and try again.',
  rejected: 'Could not send the report (HTTP {{status}})',
  unreachable: 'Could not send the report (no connection)',
  copyHint: 'You can also use "Copy to clipboard" and report it in another way.',
} satisfies typeof feedbackJa;
