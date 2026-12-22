import uniq from 'lodash/uniq';
import { type Filter } from 'nostr-tools/filter';
import * as Kind from 'nostr-tools/kinds';
import { type Event as NostrEvent } from 'nostr-tools/pure';
import { z } from 'zod';

import { channelIdOf } from '@/fork/channel/channelTags';
import { pickLatestEvent } from '@/nostr/event/comparator';

/** A channel is identified by its kind 40 event. `creator` is the pubkey of that event. */
export type Channel = { channelId: string; creator: string };

const NamedMetadataSchema = z.object({ name: z.string().trim().min(1) });

/**
 * Reads the name from the content of a kind 40 or 41 event. The other fields are not
 * checked, because an empty `picture`, for example, is common.
 */
export const parseChannelName = (content: string): string | undefined => {
  try {
    return NamedMetadataSchema.safeParse(JSON.parse(content)).data?.name;
  } catch {
    return undefined;
  }
};

export const channelUpdatesFilter = (channels: Channel[]): Filter => ({
  kinds: [Kind.ChannelMetadata],
  authors: uniq(channels.map(({ creator }) => creator)),
  '#e': uniq(channels.map(({ channelId }) => channelId)),
});

/** NIP-28: kind 41 events from anyone but the creator of the channel are ignored. */
export const isUpdateOf =
  ({ channelId, creator }: Channel) =>
  (event: NostrEvent): boolean =>
    event.kind === Kind.ChannelMetadata &&
    event.pubkey === creator &&
    channelIdOf(event.tags) === channelId;

/** The newest kind 41 that gives the channel a name. */
export const pickLatestNamedUpdate = (
  events: NostrEvent[],
  channel: Channel,
): NostrEvent | undefined =>
  pickLatestEvent(
    events.filter((event) => isUpdateOf(channel)(event) && parseChannelName(event.content) != null),
  );
