import { type Event as NostrEvent } from 'nostr-tools/pure';
import { describe, expect, it } from 'vitest';

import {
  type Channel,
  channelUpdatesFilter,
  parseChannelName,
  pickLatestNamedUpdate,
} from '@/fork/channel/channelMetadata';

const channel: Channel = { channelId: 'a'.repeat(64), creator: 'b'.repeat(64) };
const other: Channel = { channelId: 'c'.repeat(64), creator: 'd'.repeat(64) };

const updateOf = (event: Partial<NostrEvent>): NostrEvent => ({
  id: '1'.repeat(64),
  pubkey: channel.creator,
  created_at: 1_700_000_000,
  kind: 41,
  tags: [['e', channel.channelId, '', 'root']],
  content: '{"name":"Test"}',
  sig: '3'.repeat(128),
  ...event,
});

describe('parseChannelName', () => {
  it.each([
    ['{"name":"Test","about":"","picture":"","relays":[]}', 'Test'],
    ['{"name":"Test","picture":null,"relays":"wss://relay.example"}', 'Test'],
    ['{"name":"  Test\\n"}', 'Test'],
    ['{"name":""}', undefined],
    ['{"name":"  "}', undefined],
    ['{"name":null}', undefined],
    ['{"name":42}', undefined],
    ['{"about":"no name"}', undefined],
    ['{}', undefined],
    ['[]', undefined],
    ['null', undefined],
    ['"Test"', undefined],
    ['Test', undefined],
    ['', undefined],
  ])('should read %s', (content, expected) => {
    expect(parseChannelName(content)).toBe(expected);
  });
});

describe('channelUpdatesFilter', () => {
  it('should ask for the updates of all channels at once', () => {
    expect(channelUpdatesFilter([channel, other, channel])).toEqual({
      kinds: [41],
      authors: [channel.creator, other.creator],
      '#e': [channel.channelId, other.channelId],
    });
  });
});

describe('pickLatestNamedUpdate', () => {
  it('should return the newest update regardless of the order', () => {
    const older = updateOf({ id: '1'.repeat(64), created_at: 1_700_000_000 });
    const newer = updateOf({ id: '2'.repeat(64), created_at: 1_700_000_001 });
    expect(pickLatestNamedUpdate([older, newer], channel)).toBe(newer);
    expect(pickLatestNamedUpdate([newer, older], channel)).toBe(newer);
  });

  it('should accept an update without a marker', () => {
    const update = updateOf({ tags: [['e', channel.channelId]] });
    expect(pickLatestNamedUpdate([update], channel)).toBe(update);
  });

  it.each([
    ['from someone else', { pubkey: other.creator }],
    ['of another channel', { tags: [['e', other.channelId, '', 'root']] }],
    [
      'of another channel that mentions this one',
      {
        tags: [
          ['e', channel.channelId, '', 'mention'],
          ['e', other.channelId, '', 'root'],
        ],
      },
    ],
    ['without the channel', { tags: [] }],
    ['of another kind', { kind: 40 }],
    ['without a name', { content: '{"picture":"https://example.com/picture.png"}' }],
    ['that is not JSON', { content: 'Test' }],
  ])('should ignore a newer event %s', (_, event) => {
    const update = updateOf({});
    const ignored = updateOf({ id: '2'.repeat(64), created_at: 1_700_000_001, ...event });
    expect(pickLatestNamedUpdate([update, ignored], channel)).toBe(update);
    expect(pickLatestNamedUpdate([ignored], channel)).toBeUndefined();
  });
});
