import { type CustomEmojiConfig } from '@/core/useConfig';
import { type ReactionTypes } from '@/nostr/event/Reaction';
import { isAbsoluteUrl } from '@/utils/url';

/** The custom emoji of a reaction in the form the settings keep. `undefined` if there is none to add. */
export const customEmojiOf = (reaction: ReactionTypes): CustomEmojiConfig | undefined => {
  if (reaction.type !== 'CustomEmoji') return undefined;
  // The settings accept only http(s) too. A `data:` URL would fill up localStorage.
  if (!isAbsoluteUrl(reaction.url)) return undefined;
  return { shortcode: reaction.shortcode, url: reaction.url };
};

/**
 * Whether the name of an emoji is taken in the settings, which keep one image per name.
 * - `free`: nothing has the name
 * - `same`: the same image has it, so there is nothing to add
 * - `another`: another image has it, and saving the emoji would replace that image
 */
export type EmojiNameState = 'free' | 'same' | 'another';

export const emojiNameState = (
  emoji: CustomEmojiConfig,
  registered: CustomEmojiConfig | undefined,
): EmojiNameState => {
  if (registered == null) return 'free';
  return registered.url === emoji.url ? 'same' : 'another';
};
