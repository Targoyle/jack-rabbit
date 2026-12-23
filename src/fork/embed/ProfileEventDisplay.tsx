import { createMemo, type Component } from 'solid-js';

import { type Event as NostrEvent } from 'nostr-tools/pure';

import ProfileCard from '@/fork/embed/ProfileCard';
import { safeParseProfile } from '@/nostr/event/Profile';

export type ProfileEventDisplayProps = {
  event: NostrEvent;
};

/**
 * A profile event (kind 0) shown where a post is expected, such as a quote by `nevent`.
 *
 * It shows what this event says, not the latest profile of the author:
 * an event id refers to one version.
 */
const ProfileEventDisplay: Component<ProfileEventDisplayProps> = (props) => {
  const profile = createMemo(() => safeParseProfile(props.event.content));

  return <ProfileCard pubkey={props.event.pubkey} profile={profile()} />;
};

export default ProfileEventDisplay;
