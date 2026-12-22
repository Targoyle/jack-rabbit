import isValidId from '@/nostr/event/isValidId';

type EventTag = { id: string; marker?: string };

const Markers = ['root', 'reply', 'mention'];

// Some clients put a pubkey where the marker belongs. That counts as no marker.
const eventTags = (tags: string[][]): EventTag[] =>
  tags
    .filter(([tagName, eventId]) => tagName === 'e' && isValidId(eventId))
    .map(([, id, , marker]) => ({ id, marker: Markers.includes(marker) ? marker : undefined }));

/**
 * NIP-28: the `root` e tag of a channel event is the kind 40 event of the channel,
 * not a message. Many clients send only the channel's e tag and leave out the marker.
 */
export const channelIdOf = (tags: string[][]): string | undefined => {
  const events = eventTags(tags);
  const root =
    events.find(({ marker }) => marker === 'root') ?? events.find(({ marker }) => marker == null);
  return root?.id;
};

/** The message that a kind 42 replies to. Never the channel itself. */
export const repliedMessageIdOf = (tags: string[][]): string | undefined => {
  const channelId = channelIdOf(tags);
  const events = eventTags(tags).filter(({ id }) => id !== channelId);
  // NIP-10: without markers, the last e tag is the direct parent.
  const parent =
    events.find(({ marker }) => marker === 'reply') ??
    events.findLast(({ marker }) => marker == null);
  return parent?.id;
};
