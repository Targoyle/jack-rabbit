/** Texts of the post form and its settings that the fork replaced or added. Used as `fork.posting.*`. */
export const postingJa = {
  // The button takes videos and audio too, so it no longer says "image".
  uploadMedia: 'メディアを投稿',
  localConversion: 'ローカル変換（試験機能）',
  localConversionDescription:
    '画像を、送る前にこの端末で縮小、圧縮します。nostr.build の無料アカウントでだけ働きます。',
};

export const postingEn = {
  uploadMedia: 'Upload media',
  localConversion: 'Local conversion (experimental)',
  localConversionDescription:
    'Shrinks and compresses images on this device before the upload. Works only with free accounts of nostr.build.',
} satisfies typeof postingJa;
