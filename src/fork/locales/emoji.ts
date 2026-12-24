/** Texts for adding the custom emoji of a reaction. Used as `fork.emoji.*`. */
export const emojiJa = {
  add: 'このカスタム絵文字を追加',
  added: '追加済み',
  confirmReplace:
    ':{{shortcode}}: という名前の絵文字は、別の画像で登録されています。この画像に置き換えますか？',
};

export const emojiEn = {
  add: 'Add this custom emoji',
  added: 'Added',
  confirmReplace:
    'An emoji named :{{shortcode}}: is already registered with another image. Replace it with this image?',
} satisfies typeof emojiJa;
