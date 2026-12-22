import { type Event as NostrEvent } from 'nostr-tools/pure';
import { describe, expect, it } from 'vitest';

import ChannelMessage from '@/fork/channel/ChannelMessage';

const channel = 'a'.repeat(64);
const message = 'b'.repeat(64);

const eventOf = (event: Partial<NostrEvent>): NostrEvent => ({
  id: '1'.repeat(64),
  pubkey: '2'.repeat(64),
  created_at: 1_700_000_000,
  kind: 42,
  tags: [],
  content: '',
  sig: '3'.repeat(128),
  ...event,
});

describe('ChannelMessage', () => {
  it.each([1, 40, 41, 43])('should refuse kind %i', (kind) => {
    expect(() => new ChannelMessage(eventOf({ kind }))).toThrow(TypeError);
  });

  it('should tell the channel from the replied message', () => {
    const event = new ChannelMessage(
      eventOf({
        tags: [
          ['e', channel, '', 'root'],
          ['e', message, '', 'reply'],
        ],
      }),
    );
    expect(event.channelId()).toBe(channel);
    expect(event.repliedMessageId()).toBe(message);
  });

  it('should parse the content like a text note', () => {
    const event = new ChannelMessage(
      eventOf({
        content: 'hello :wave: https://example.com/',
        tags: [
          ['e', channel, '', 'root'],
          ['emoji', 'wave', 'https://example.com/wave.png'],
          ['content-warning', 'test'],
        ],
      }),
    );
    expect(event.parsed().map(({ type }) => type)).toEqual([
      'PlainText',
      'CustomEmojiResolved',
      'PlainText',
      'URL',
    ]);
    expect(event.contentWarning()).toEqual({ contentWarning: true, reason: 'test' });
  });
});
