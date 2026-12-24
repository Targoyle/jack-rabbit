import { type Component, Show, createMemo } from 'solid-js';

import useConfig, { type CustomEmojiConfig } from '@/core/useConfig';
import { customEmojiOf, emojiNameState } from '@/fork/emoji/reactionEmoji';
import { useTranslation } from '@/i18n/useTranslation';
import { type ReactionTypes } from '@/nostr/event/Reaction';

type AddReactionEmojiButtonProps = {
  reactionTypes: ReactionTypes;
};

/**
 * Adds the custom emoji of a reaction to the ones in the settings.
 * Nothing is shown for reactions without a custom emoji.
 */
const AddReactionEmojiButton: Component<AddReactionEmojiButtonProps> = (props) => {
  const i18n = useTranslation();
  const { getEmoji, saveEmoji } = useConfig();

  const emoji = createMemo(() => customEmojiOf(props.reactionTypes));

  const add = (e: CustomEmojiConfig) => {
    if (
      emojiNameState(e, getEmoji(e.shortcode)) === 'another' &&
      !window.confirm(i18n.t('fork.emoji.confirmReplace', { shortcode: e.shortcode }))
    ) {
      return;
    }
    saveEmoji(e);
  };

  return (
    <Show when={emoji()} keyed>
      {(e) => (
        <Show
          when={emojiNameState(e, getEmoji(e.shortcode)) !== 'same'}
          fallback={
            <span class="shrink-0 self-center px-2 text-xs text-fg-secondary">
              {i18n.t('fork.emoji.added')}
            </span>
          }
        >
          <button
            type="button"
            class="shrink-0 self-center rounded-sm border border-border px-2 py-1 text-xs hover:bg-bg-tertiary"
            title={`:${e.shortcode}:`}
            onClick={() => add(e)}
          >
            {i18n.t('fork.emoji.add')}
          </button>
        </Show>
      )}
    </Show>
  );
};

export default AddReactionEmojiButton;
