import * as Kind from 'nostr-tools/kinds';
import { type Event as NostrEvent } from 'nostr-tools/pure';

import { channelIdOf, repliedMessageIdOf } from '@/fork/channel/channelTags';
import TextNoteLike from '@/nostr/event/TextNoteLike';

/**
 * NIP-28 channel message (kind 42).
 *
 * `rootEvent()` and `replyingToEvent()` of the base class read the tags as those of
 * a text note, so they may return the channel. Use the methods below instead.
 */
export default class ChannelMessage extends TextNoteLike {
  constructor(rawEvent: NostrEvent) {
    if (rawEvent.kind !== Kind.ChannelMessage) {
      throw new TypeError(`kind should be 42 but it was ${rawEvent.kind}`);
    }
    super(rawEvent);
  }

  channelId(): string | undefined {
    return channelIdOf(this.tags);
  }

  repliedMessageId(): string | undefined {
    return repliedMessageIdOf(this.tags);
  }
}
