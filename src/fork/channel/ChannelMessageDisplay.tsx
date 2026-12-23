import { createMemo, For, Show, type Component } from 'solid-js';

import ChatBubbleLeftRight from 'heroicons/24/outline/chat-bubble-left-right.svg';
import * as Kind from 'nostr-tools/kinds';
import { type Event as NostrEvent } from 'nostr-tools/pure';

import EventDisplayById from '@/components/event/EventDisplayById';
import ContentWarningDisplay from '@/components/event/textNote/ContentWarningDisplay';
import GeneralUserMentionDisplay from '@/components/event/textNote/GeneralUserMentionDisplay';
import TextNoteContentDisplay from '@/components/event/textNote/TextNoteContentDisplay';
import Post from '@/components/Post';
import LazyLoad from '@/components/utils/LazyLoad';
import ChannelMessage from '@/fork/channel/ChannelMessage';
import useChannelName from '@/fork/channel/useChannelName';
import { replyRecipientsOf } from '@/fork/embed/replyRecipients';
import useModalState from '@/hooks/useModalState';
import { useTranslation } from '@/i18n/useTranslation';
import useEvent from '@/nostr/useEvent';

export type ChannelMessageDisplayProps = {
  event: NostrEvent;
  embedding?: boolean;
};

const ChannelLine: Component<{ channelId: string | undefined }> = (props) => {
  const i18n = useTranslation();
  const name = useChannelName(() => props.channelId);

  return (
    <div
      class="flex items-center gap-1 text-xs text-fg-secondary"
      title={i18n.t('fork.channel.channel')}
    >
      <span class="inline-block size-4 shrink-0" aria-hidden="true">
        <ChatBubbleLeftRight />
      </span>
      <span class="truncate">{name() ?? i18n.t('fork.channel.channel')}</span>
    </div>
  );
};

const RepliedMessage: Component<{ eventId: string }> = (props) => {
  // This shares the query of EventDisplayById, so it does not cost another request.
  const { event } = useEvent(() => ({ eventId: props.eventId }));
  // The tag may point to something else, such as the channel that another client marked as reply.
  const isOtherKind = () => {
    const ev = event();
    return ev != null && ev.kind !== Kind.ChannelMessage;
  };

  return (
    <Show when={!isOtherKind()}>
      <div class="mt-1 rounded-sm border border-border p-1">
        <EventDisplayById eventId={props.eventId} actions={false} embedding={false} />
      </div>
    </Show>
  );
};

/** NIP-28 channel message (kind 42), displayed like a text note without the actions. */
const ChannelMessageDisplay: Component<ChannelMessageDisplayProps> = (props) => {
  const i18n = useTranslation();
  const { showProfile } = useModalState();

  const event = createMemo(() => new ChannelMessage(props.event));
  const replyToPubkeys = createMemo(() =>
    replyRecipientsOf(event(), event().repliedMessageId() != null),
  );
  const embedding = () => props.embedding ?? true;

  const repliedMessageId = (): string | undefined => {
    const id = event().repliedMessageId();
    if (!embedding() || id == null || event().containsEventMention(id)) return undefined;
    return id;
  };

  return (
    <Post
      authorPubkey={event().pubkey}
      createdAt={event().createdAtAsDate()}
      content={
        <>
          <ChannelLine channelId={event().channelId()} />
          <Show when={repliedMessageId()} keyed>
            {(id) => (
              <LazyLoad fallback={<div class="h-12" />}>
                {() => <RepliedMessage eventId={id} />}
              </LazyLoad>
            )}
          </Show>
          <Show when={replyToPubkeys().length > 0}>
            <div class="text-xs">
              {i18n.t('post.replyToPre')}
              <For each={replyToPubkeys()}>
                {(pubkey) => (
                  <button
                    class="max-w-full truncate pr-1 align-bottom text-link select-text hover:underline"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      showProfile(pubkey);
                    }}
                  >
                    <GeneralUserMentionDisplay pubkey={pubkey} />
                  </button>
                )}
              </For>
              {i18n.t('post.replyToPost')}
            </div>
          </Show>
          <ContentWarningDisplay contentWarning={event().contentWarning()}>
            <div class="content wrap-break-word whitespace-pre-wrap">
              <TextNoteContentDisplay
                parsed={event().parsed()}
                embedding={embedding()}
                initialHidden={event().contentWarning().contentWarning}
              />
            </div>
          </ContentWarningDisplay>
        </>
      }
      onShowProfile={() => showProfile(event().pubkey)}
    />
  );
};

export default ChannelMessageDisplay;
