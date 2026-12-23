import { Show, type Component } from 'solid-js';

import useModalState from '@/hooks/useModalState';
import { type Profile } from '@/nostr/event/Profile';
import npubEncodeFallback from '@/utils/npubEncodeFallback';
import { thumbnailUrl } from '@/utils/url';

export type ProfileCardProps = {
  pubkey: string;
  /** The profile to show. The caller decides which version it is. */
  profile: Profile | null;
  /** Draws the border. Leave it out where the card is already inside a box. */
  framed?: boolean;
};

/** A profile (kind 0) that a post quotes. It opens the profile, like a mention does. */
const ProfileCard: Component<ProfileCardProps> = (props) => {
  const { showProfile } = useModalState();

  return (
    <button
      type="button"
      class="flex w-full gap-1 text-left hover:bg-bg-tertiary"
      classList={{ 'my-1 rounded-sm border border-border p-1': props.framed ?? false }}
      onClick={(ev) => {
        ev.stopPropagation();
        showProfile(props.pubkey);
      }}
    >
      <div class="size-10 shrink-0 overflow-hidden rounded-sm">
        <Show when={props.profile?.picture} keyed>
          {(url) => (
            <img
              src={thumbnailUrl(url, 'icon')}
              alt="icon"
              referrerpolicy="no-referrer"
              class="size-full object-cover"
            />
          )}
        </Show>
      </div>
      <div class="min-w-0 flex-auto">
        <div class="flex min-w-0 text-xs">
          <Show when={(props.profile?.display_name?.length ?? 0) > 0}>
            <div class="truncate pr-1 font-bold">{props.profile?.display_name}</div>
          </Show>
          <div class="truncate text-fg-secondary">
            <Show
              when={(props.profile?.name?.length ?? 0) > 0}
              fallback={`@${npubEncodeFallback(props.pubkey)}`}
            >
              @{props.profile?.name}
            </Show>
          </div>
        </div>
        <Show when={(props.profile?.about?.length ?? 0) > 0}>
          <div class="line-clamp-3 text-xs wrap-break-word whitespace-pre-wrap">
            {props.profile?.about}
          </div>
        </Show>
      </div>
    </button>
  );
};

export default ProfileCard;
