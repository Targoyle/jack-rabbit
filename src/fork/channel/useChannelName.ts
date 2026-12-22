import { createMemo } from 'solid-js';

import { createQuery } from '@tanstack/solid-query';
import * as Kind from 'nostr-tools/kinds';
import { type Event as NostrEvent } from 'nostr-tools/pure';

import useConfig from '@/core/useConfig';
import {
  type Channel,
  parseChannelName,
  pickLatestNamedUpdate,
} from '@/fork/channel/channelMetadata';
import fetchChannelUpdates from '@/fork/channel/fetchChannelUpdates';
import useEvent from '@/nostr/useEvent';
import ensureNonNull from '@/utils/ensureNonNull';

const queryKeyUseChannelUpdate = (channel: Channel | null) =>
  ['useChannelUpdate', channel] as const;

/** The current name of a channel, or undefined while it is not known. */
const useChannelName = (channelIdProvider: () => string | undefined) => {
  const { shouldMuteEvent } = useConfig();

  const { event: rootEvent } = useEvent(() =>
    ensureNonNull([channelIdProvider()] as const)(([eventId]) => ({ eventId })),
  );

  // The root e tag is written by the author of the message, so it can be any event.
  const creation = createMemo((): NostrEvent | null => {
    const event = rootEvent();
    if (event == null || event.kind !== Kind.ChannelCreation || shouldMuteEvent(event)) return null;
    return event;
  });

  const channel = createMemo((): Channel | null => {
    const event = creation();
    return event == null ? null : { channelId: event.id, creator: event.pubkey };
  });

  const query = createQuery(() => ({
    queryKey: queryKeyUseChannelUpdate(channel()),
    queryFn: async ({ queryKey, client, signal }): Promise<NostrEvent | null> => {
      const [, currentChannel] = queryKey;
      if (currentChannel == null) return null;
      const events = await fetchChannelUpdates(currentChannel, signal);
      // Relays that do not answer look the same as no update, so the known one is kept.
      const known = client.getQueryData<NostrEvent | null>(queryKey);
      return (
        pickLatestNamedUpdate(known == null ? events : [...events, known], currentChannel) ?? null
      );
    },
    staleTime: 5 * 60 * 1000, // 5 min
    gcTime: 4 * 60 * 60 * 1000, // 4 hour
    refetchOnWindowFocus: false,
  }));

  const name = createMemo((): string | undefined => {
    const created = creation();
    if (created == null) return undefined;
    return parseChannelName(query.data?.content ?? '') ?? parseChannelName(created.content);
  });

  return name;
};

export default useChannelName;
