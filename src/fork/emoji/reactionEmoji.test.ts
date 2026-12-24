import { describe, expect, it } from 'vitest';

import { customEmojiOf, emojiNameState } from '@/fork/emoji/reactionEmoji';
import Reaction from '@/nostr/event/Reaction';

const reactionTypes = (content: string, tags: string[][] = []) =>
  new Reaction({
    id: '1'.repeat(64),
    pubkey: '2'.repeat(64),
    sig: '3'.repeat(128),
    kind: 7,
    created_at: 0,
    content,
    tags,
  }).toReactionTypes();

describe('customEmojiOf', () => {
  it('returns the name and the image of a custom emoji', () => {
    const reaction = reactionTypes(':smiley:', [
      ['emoji', 'smiley', 'https://example.com/smiley.png'],
    ]);
    expect(customEmojiOf(reaction)).toEqual({
      shortcode: 'smiley',
      url: 'https://example.com/smiley.png',
    });
  });

  it.each([
    ['a like', '+', []],
    ['an empty content', '', []],
    ['a Unicode emoji', '👍', []],
    ['a name without its image', ':smiley:', []],
    ['an image in a data URL', ':smiley:', [['emoji', 'smiley', 'data:image/png;base64,AAAA']]],
    ['an image without a valid URL', ':smiley:', [['emoji', 'smiley', 'smiley.png']]],
  ])('returns undefined for %s', (_, content, tags) => {
    expect(customEmojiOf(reactionTypes(content, tags))).toBeUndefined();
  });
});

describe('emojiNameState', () => {
  const emoji = { shortcode: 'smiley', url: 'https://example.com/smiley.png' };

  it('tells whether the name is free, has the same image, or has another image', () => {
    expect(emojiNameState(emoji, undefined)).toBe('free');
    expect(emojiNameState(emoji, { ...emoji })).toBe('same');
    expect(emojiNameState(emoji, { ...emoji, url: 'https://example.com/other.png' })).toBe(
      'another',
    );
  });
});
