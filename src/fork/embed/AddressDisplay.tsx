import { createMemo, Match, Show, Switch, type Component } from 'solid-js';

import { type AddressPointer } from 'nostr-tools/nip19';
import { type Event as NostrEvent } from 'nostr-tools/pure';

import ProfileListItem from '@/components/event/ProfileListItem';
import useConfig from '@/core/useConfig';
import { addressTargetOf, type AddressTarget } from '@/fork/embed/addressTarget';
import { summarizeEvent } from '@/fork/embed/eventSummary';
import ProfileCard from '@/fork/embed/ProfileCard';
import useModalState from '@/hooks/useModalState';
import { useTranslation } from '@/i18n/useTranslation';
import useParameterizedReplaceableEvent from '@/nostr/useParameterizedReplaceableEvent';
import useProfile from '@/nostr/useProfile';
import useReplaceableEvent from '@/nostr/useReplaceableEvent';

export type AddressDisplayProps = {
  pointer: AddressPointer;
  /** The text in the post: `naddr1...`, with or without the `nostr:` prefix. */
  content: string;
};

type EventTarget = Extract<AddressTarget, { type: 'Replaceable' | 'Addressable' }>;

const AddressLink: Component<{ content: string }> = (props) => {
  const href = () => `nostr:${props.content.replace(/^nostr:/i, '')}`;

  return (
    <a class="text-link underline" href={href()}>
      {href()}
    </a>
  );
};

/** The latest profile of a user, which is what an address of kind 0 means. */
const LatestProfileCard: Component<{ pubkey: string }> = (props) => {
  const { isPubkeyMuted } = useConfig();
  const { profile } = useProfile(() => ({ pubkey: props.pubkey }));

  return (
    <Show when={!isPubkeyMuted(props.pubkey)}>
      <ProfileCard pubkey={props.pubkey} profile={profile()} framed />
    </Show>
  );
};

/** An event of a kind that has no display of its own: the author and what its tags say. */
const EventSummaryDisplay: Component<{ event: NostrEvent; content: string }> = (props) => {
  const i18n = useTranslation();
  const { showProfile } = useModalState();
  const summary = createMemo(() => summarizeEvent(props.event));

  return (
    <>
      <ProfileListItem
        pubkey={props.event.pubkey}
        onShowProfile={() => showProfile(props.event.pubkey)}
      />
      <Show when={summary().title} keyed>
        {(title) => <div class="truncate font-bold">{title}</div>}
      </Show>
      <Show when={summary().description} keyed>
        {(description) => <div class="line-clamp-3 text-xs wrap-break-word">{description}</div>}
      </Show>
      <div class="truncate text-xs text-fg-secondary">
        {i18n.t('post.unsupportedKind', { kind: props.event.kind })}{' '}
        <AddressLink content={props.content} />
      </div>
    </>
  );
};

const AddressedEventCard: Component<{ target: EventTarget; content: string }> = (props) => {
  const i18n = useTranslation();
  const { shouldMuteEvent } = useConfig();

  // Only one of the two asks the relays. The other gets no props and resolves to null.
  const replaceable = useReplaceableEvent(() =>
    props.target.type === 'Replaceable'
      ? { kind: props.target.kind, author: props.target.author }
      : null,
  );
  const addressable = useParameterizedReplaceableEvent(() =>
    props.target.type === 'Addressable'
      ? {
          kind: props.target.kind,
          author: props.target.author,
          identifier: props.target.identifier,
        }
      : null,
  );
  const current = () => (props.target.type === 'Replaceable' ? replaceable : addressable);

  const event = () => current().event();
  const hidden = () => {
    const ev = event();
    return ev != null && shouldMuteEvent(ev);
  };

  return (
    <Show when={!hidden()}>
      <div class="my-1 rounded-sm border border-border p-1">
        <Switch
          fallback={
            <div class="truncate">
              {i18n.t('post.failedToFetchEvent')} <AddressLink content={props.content} />
            </div>
          }
        >
          <Match when={event()} keyed>
            {(ev) => <EventSummaryDisplay event={ev} content={props.content} />}
          </Match>
          <Match when={current().query.isLoading}>
            <div class="truncate">
              {i18n.t('general.loading')} <AddressLink content={props.content} />
            </div>
          </Match>
        </Switch>
      </div>
    </Show>
  );
};

/**
 * What an `naddr` in a post points to (NIP-19, quoted as in NIP-18).
 *
 * A profile is shown as a card. Any other kind is shown as the author and a summary,
 * because this client renders no replaceable or addressable kind as a post.
 */
const AddressDisplay: Component<AddressDisplayProps> = (props) => {
  const target = createMemo(() => addressTargetOf(props.pointer));

  const profileTarget = () => {
    const t = target();
    return t.type === 'Profile' ? t : undefined;
  };
  const eventTarget = (): EventTarget | undefined => {
    const t = target();
    return t.type === 'Replaceable' || t.type === 'Addressable' ? t : undefined;
  };

  return (
    <Switch fallback={<span class="text-link underline">{props.content}</span>}>
      <Match when={profileTarget()} keyed>
        {(t) => <LatestProfileCard pubkey={t.pubkey} />}
      </Match>
      <Match when={eventTarget()} keyed>
        {(t) => <AddressedEventCard target={t} content={props.content} />}
      </Match>
    </Switch>
  );
};

export default AddressDisplay;
